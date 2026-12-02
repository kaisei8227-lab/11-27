package com.example.cardgame.model;

import java.time.LocalDateTime;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** パークの全体チャットの発言（全プレイヤーで共有。あとから入った人も最近の発言を見られるよう保存する） */
@Entity
@Table(name = "park_messages")
public class ParkMessage {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private Long userId;
    private String username;
    /** 発言した人のエンブレム（リーダーの丸アイコンの id、例: leader_noble） */
    private String emblem;
    private String title;

    @Column(length = 200)
    private String text;

    private LocalDateTime createdAt = LocalDateTime.now();

    public ParkMessage() {}

    public ParkMessage(Long userId, String username, String emblem, String title, String text) {
        this.userId = userId;
        this.username = username;
        this.emblem = emblem;
        this.title = title;
        this.text = text;
    }

    public Long getId() { return id; }
    public Long getUserId() { return userId; }
    public String getUsername() { return username; }
    public String getEmblem() { return emblem; }
    public String getTitle() { return title; }
    public String getText() { return text; }
    public LocalDateTime getCreatedAt() { return createdAt; }
}
