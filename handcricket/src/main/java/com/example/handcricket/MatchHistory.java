// src/main/java/com/example/handcricket/MatchHistory.java
package com.example.handcricket;

import org.springframework.data.annotation.Id;
import java.time.LocalDateTime;

public record MatchHistory(
    @Id Long id, 
    Long playerId, 
    int playerScore, 
    int aiScore, 
    String result, 
    LocalDateTime playedAt
) {}