package com.example.cardgame.controller;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseBody;

import com.example.cardgame.model.ParkMessage;
import com.example.cardgame.repository.ParkMessageRepository;
import com.example.cardgame.repository.UserRepository;

/**
 * シャドバパーク風のロビー（WebSocket / STOMP）
 *
 * クライアント → サーバー
 *   /app/lobby/move   { userId, x, y, avatar: {...}, title }   入室・移動（20秒ごとの生存通知も兼ねる）
 *   /app/lobby/chat   { userId, text }                          チャット（100文字まで）
 *   /app/lobby/emote  { userId, emote }                         エモート
 *   /app/lobby/leave  { userId }                                退室
 *
 * サーバー → クライアント（/topic/lobby）
 *   { type: "STATE", users: [...] }  入室した人がいた時の全員の状態
 *   { type: "MOVE" | "CHAT" | "EMOTE" | "LEAVE", user / userId, ... }
 *
 * 全体チャットは保存しておき、GET /api/park/chat で最近の50件を返す（あとから入った人も見られる）
 */
@Controller
public class LobbyController {

    private static final long TIMEOUT_MS = 60_000;          // 60秒通知がなければ退室扱い
    private static final List<String> EMOTES = List.of("👋", "😄", "😢", "😡", "⚔️", "✨", "👍", "❤️");

    private final SimpMessagingTemplate messaging;
    private final UserRepository userRepository;
    private final ParkMessageRepository chatRepository;
    /** 連投を防ぐ：最後に発言した時刻 */
    private final Map<Long, Long> lastChat = new ConcurrentHashMap<>();
    /** userId → { id, name, title, avatar, x, y, seen } */
    private final Map<Long, Map<String, Object>> present = new ConcurrentHashMap<>();

    public LobbyController(SimpMessagingTemplate messaging, UserRepository userRepository, ParkMessageRepository chatRepository) {
        this.messaging = messaging;
        this.userRepository = userRepository;
        this.chatRepository = chatRepository;
    }

    /** 最近の全体チャット（古い順に50件） */
    @GetMapping("/api/park/chat")
    @ResponseBody
    public List<Map<String, Object>> recentChat() {
        List<ParkMessage> list = new ArrayList<>(chatRepository.findTop50ByOrderByIdDesc());
        java.util.Collections.reverse(list);
        List<Map<String, Object>> out = new ArrayList<>();
        for (ParkMessage m : list) out.add(chatView(m));
        return out;
    }

    private static Map<String, Object> chatView(ParkMessage m) {
        Map<String, Object> v = new HashMap<>();
        v.put("type", "CHAT");
        v.put("id", m.getId());
        v.put("userId", m.getUserId());
        v.put("name", m.getUsername() == null ? "" : m.getUsername());
        v.put("emblem", m.getEmblem() == null ? "" : m.getEmblem());
        v.put("title", m.getTitle() == null ? "" : m.getTitle());
        v.put("text", m.getText());
        v.put("at", m.getCreatedAt() == null ? "" : m.getCreatedAt().toString());
        return v;
    }

    @MessageMapping("/lobby/move")
    public void move(@Payload Map<String, Object> req) {
        Long id = userId(req);
        if (id == null) return;
        pruneOld();
        boolean isNew = !present.containsKey(id);
        Map<String, Object> u = present.computeIfAbsent(id, k -> new HashMap<>());
        u.put("id", id);
        userRepository.findById(id).ifPresent(user -> u.put("name", user.getUsername()));
        u.put("title", limit(req.get("title"), 30));
        if (req.get("avatar") instanceof Map<?, ?> avatar) u.put("avatar", avatar);
        u.put("x", clamp(req.get("x")));
        u.put("y", clamp(req.get("y")));
        u.put("seen", System.currentTimeMillis());

        if (isNew) {
            send("/topic/lobby", Map.of("type", "STATE", "users", snapshot()));
        } else {
            send("/topic/lobby", Map.of("type", "MOVE", "user", publicView(u)));
        }
    }

    /** WebSocket がつながらない時の送信（保存して、つながっている人には配信する） */
    @PostMapping("/api/park/chat")
    @ResponseBody
    public Map<String, Object> postChat(@RequestBody Map<String, Object> req) {
        Map<String, Object> v = saveChat(req);
        return v == null ? Map.of("ok", false) : v;
    }

    @MessageMapping("/lobby/chat")
    public void chat(@Payload Map<String, Object> req) {
        saveChat(req);
    }

    /** 発言を保存して全員に配信する。保存しなかった時は null */
    private Map<String, Object> saveChat(Map<String, Object> req) {
        Long id = userId(req);
        if (id == null) return null;
        String text = limit(req.get("text"), 100);
        if (text.isEmpty()) return null;
        long now = System.currentTimeMillis();
        Long last = lastChat.get(id);
        if (last != null && now - last < 1000) return null; // 1秒に1回まで
        lastChat.put(id, now);
        if (present.containsKey(id)) present.get(id).put("seen", now);
        String name = userRepository.findById(id).map(u -> u.getUsername()).orElse("");
        String emblem = limit(req.get("emblem"), 40);
        if (!emblem.matches("leader_[a-z0-9]+")) emblem = "";
        String title = limit(req.get("title"), 30);
        ParkMessage saved = chatRepository.save(new ParkMessage(id, name, emblem, title, text));
        Map<String, Object> v = chatView(saved);
        send("/topic/lobby", v);
        return v;
    }

    @MessageMapping("/lobby/emote")
    public void emote(@Payload Map<String, Object> req) {
        Long id = userId(req);
        String emote = limit(req.get("emote"), 4);
        if (id == null || !present.containsKey(id) || !EMOTES.contains(emote)) return;
        send("/topic/lobby", Map.of("type", "EMOTE", "userId", id, "emote", emote));
    }

    @MessageMapping("/lobby/leave")
    public void leave(@Payload Map<String, Object> req) {
        Long id = userId(req);
        if (id == null || present.remove(id) == null) return;
        send("/topic/lobby", Map.of("type", "LEAVE", "userId", id));
    }

    private void pruneOld() {
        long now = System.currentTimeMillis();
        present.entrySet().removeIf(e -> {
            boolean old = now - ((Number) e.getValue().getOrDefault("seen", 0L)).longValue() > TIMEOUT_MS;
            if (old) send("/topic/lobby", Map.of("type", "LEAVE", "userId", e.getKey()));
            return old;
        });
    }

    private List<Map<String, Object>> snapshot() {
        List<Map<String, Object>> list = new ArrayList<>();
        present.values().forEach(u -> list.add(publicView(u)));
        return list;
    }

    private static Map<String, Object> publicView(Map<String, Object> u) {
        Map<String, Object> m = new HashMap<>(u);
        m.remove("seen");
        return m;
    }

    private Long userId(Map<String, Object> req) {
        if (!(req.get("userId") instanceof Number n)) return null;
        long id = n.longValue();
        return userRepository.existsById(id) ? id : null;
    }

    /** 座標は 0〜100（画面の割合） */
    private static double clamp(Object v) {
        double d = v instanceof Number n ? n.doubleValue() : 50;
        return Math.max(0, Math.min(100, d));
    }

    private static String limit(Object v, int max) {
        if (!(v instanceof String s)) return "";
        s = s.trim();
        return s.length() > max ? s.substring(0, max) : s;
    }

    /**
     * Spring 7 では convertAndSend(宛先, Map) が「宛先＋本文」と「本文＋ヘッダー」のどちらにも当てはまって
     * コンパイルエラーになるため、本文を Object として渡す
     */
    private void send(String destination, Object payload) {
        messaging.convertAndSend(destination, payload);
    }
}
