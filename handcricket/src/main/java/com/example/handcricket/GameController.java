// src/main/java/com/example/handcricketapi/GameController.java
package com.example.handcricket;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

@RestController
@CrossOrigin(origins = {"http://localhost:3000", "http://localhost:5173"}) // allow both ports
@RequestMapping("/api/game")
public class GameController {

    private static final Logger log = LoggerFactory.getLogger(GameController.class);

    private final JdbcClient jdbcClient;
    private final PlayerRepository playerRepository;

    public GameController(JdbcClient jdbcClient, PlayerRepository playerRepository) {
        this.jdbcClient = jdbcClient;
        this.playerRepository = playerRepository;
    }

    @PostMapping("/player")
    public ResponseEntity<Player> createPlayer(@RequestBody Player player) {
        try {
            Player saved = playerRepository.save(new Player(null, player.name()));
            return ResponseEntity.status(HttpStatus.CREATED).body(saved);
        } catch (Exception ex) {
            log.error("Error creating player", ex);
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Could not create player");
        }
    }

    @PostMapping("/history")
    public ResponseEntity<Void> saveMatch(@RequestBody MatchHistoryRequest request) {
        try {
            log.info("Attempting to save match: playerId={}, playerScore={}, aiScore={}, result={}", 
                request.playerId(), request.playerScore(), request.aiScore(), request.result());
            
            int rowsAffected = jdbcClient.sql("INSERT INTO match_history(player_id, player_score, ai_score, result) VALUES(?,?,?,?)")
                    .params(request.playerId(), request.playerScore(), request.aiScore(), request.result())
                    .update();
                    
            log.info("Match save completed. Rows affected: {}", rowsAffected);
            return ResponseEntity.ok().build();
        } catch (Exception ex) {
            log.error("Error saving match history", ex);
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Could not save match history: " + ex.getMessage());
        }
    }
    
    // Test endpoint to manually save a match
    @PostMapping("/test-match")
    public ResponseEntity<String> testSaveMatch() {
        try {
            // Test with player ID 1 (should exist based on your 13 players)
            log.info("Testing match save with playerId=1");
            
            int rowsAffected = jdbcClient.sql("INSERT INTO match_history(player_id, player_score, ai_score, result) VALUES(?,?,?,?)")
                    .params(1L, 10, 8, "WIN")
                    .update();
                    
            log.info("Test match save completed. Rows affected: {}", rowsAffected);
            
            // Check if it was saved
            var count = jdbcClient.sql("SELECT COUNT(*) as count FROM match_history").query().singleRow();
            
            return ResponseEntity.ok("Test match saved! Rows affected: " + rowsAffected + ", Total matches now: " + count.get("count"));
        } catch (Exception ex) {
            log.error("Error in test match save", ex);
            return ResponseEntity.ok("Error: " + ex.getMessage());
        }
    }

    // Simple request record for match saving
    public record MatchHistoryRequest(
        Long playerId,
        Integer playerScore, 
        Integer aiScore,
        String result
    ) {}
    
    @GetMapping("/history/{playerId}")
    public ResponseEntity<List<MatchHistory>> getHistory(@PathVariable Long playerId) {
        try {
            List<MatchHistory> list = jdbcClient.sql("SELECT * FROM match_history WHERE player_id = :id ORDER BY played_at DESC")
                    .param("id", playerId)
                    .query(MatchHistory.class)
                    .list();
            return ResponseEntity.ok(list);
        } catch (Exception ex) {
            log.error("Error fetching match history for player {}", playerId, ex);
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Could not fetch match history");
        }
    }
    
    @GetMapping("/highscores")
    public ResponseEntity<List<HighScoreRow>> getHighScores() {
        try {
            // Ensure column aliases exactly match HighScoreRow record field names
            List<HighScoreRow> list = jdbcClient.sql(
                "SELECT m.id as id, p.name as playerName, m.player_score as playerScore, " +
                "m.ai_score as aiScore, m.result as result, m.played_at as playedAt " +
                "FROM match_history m JOIN player p ON m.player_id = p.id " +
                "ORDER BY m.player_score DESC, m.played_at DESC LIMIT 10"
            )
            .query(HighScoreRow.class)
            .list();
            
            log.info("Highscores query returned {} results", list.size());
            
            // If no results, try to understand why
            if (list.isEmpty()) {
                var rawCount = jdbcClient.sql("SELECT COUNT(*) as count FROM match_history").query().singleRow();
                log.info("Total match_history records: {}", rawCount.get("count"));
            }
            
            return ResponseEntity.ok(list);
        } catch (Exception ex) {
            log.error("Error fetching high scores", ex);
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Could not fetch high scores: " + ex.getMessage());
        }
    }
    
    // Simple test endpoint that returns raw leaderboard data
    @GetMapping("/leaderboard-simple")
    public ResponseEntity<String> getLeaderboardSimple() {
        try {
            var results = jdbcClient.sql(
                "SELECT p.name, m.player_score, m.ai_score, m.played_at " +
                "FROM match_history m JOIN player p ON m.player_id = p.id " +
                "ORDER BY m.player_score DESC LIMIT 5"
            ).query().listOfRows();
            
            StringBuilder sb = new StringBuilder();
            sb.append("<h2>Leaderboard Data:</h2>");
            for (var row : results) {
                sb.append(String.format("<p>%s: %d vs %d (played: %s)</p>", 
                    row.get("name"), row.get("player_score"), row.get("ai_score"), row.get("played_at")));
            }
            
            if (results.isEmpty()) {
                // Check if we have any data at all
                var playerCount = jdbcClient.sql("SELECT COUNT(*) as count FROM player").query().singleRow();
                var matchCount = jdbcClient.sql("SELECT COUNT(*) as count FROM match_history").query().singleRow();
                sb.append("<p>No leaderboard data found.</p>");
                sb.append(String.format("<p>Players in DB: %s</p>", playerCount.get("count")));
                sb.append(String.format("<p>Matches in DB: %s</p>", matchCount.get("count")));
            }
            
            return ResponseEntity.ok(sb.toString());
        } catch (Exception ex) {
            return ResponseEntity.ok("<p>Error: " + ex.getMessage() + "</p>");
        }
    }
}