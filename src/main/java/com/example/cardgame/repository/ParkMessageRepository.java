package com.example.cardgame.repository;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import com.example.cardgame.model.ParkMessage;

@Repository
public interface ParkMessageRepository extends JpaRepository<ParkMessage, Long> {
    List<ParkMessage> findTop50ByOrderByIdDesc();
}
