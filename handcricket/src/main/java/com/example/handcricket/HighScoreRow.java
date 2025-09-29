package com.example.handcricket;

import java.time.LocalDateTime;

public record HighScoreRow(
    Long id,
    String playerName,
    Integer playerScore,
    Integer aiScore,
    String result,
    LocalDateTime playedAt
) {}