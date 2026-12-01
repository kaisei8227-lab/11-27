package com.example.cardgame.config;

import java.time.Duration;

import org.springframework.context.annotation.Configuration;
import org.springframework.http.CacheControl;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * 画像（/img/**）をブラウザに長くキャッシュさせる。
 * カード・クラスの画像は URL に ?v=ファイルサイズ が付くので、差し替えた時は別の URL として読み直される。
 * それ以外の画像（背景・紋章など）も1日はキャッシュされ、毎回の読み込みが減る。
 */
@Configuration
public class StaticCacheConfig implements WebMvcConfigurer {

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        registry.addResourceHandler("/img/cards/**", "/img/classes/**")
                .addResourceLocations("classpath:/static/img/cards/", "classpath:/static/img/classes/")
                .setCacheControl(CacheControl.maxAge(Duration.ofDays(30)).cachePublic());
        registry.addResourceHandler("/img/**")
                .addResourceLocations("classpath:/static/img/")
                .setCacheControl(CacheControl.maxAge(Duration.ofDays(1)).cachePublic());
    }
}
