// src/main/java/com/example/handcricketapi/PlayerRepository.java
package com.example.handcricket;
import org.springframework.data.repository.CrudRepository;

public interface PlayerRepository extends CrudRepository<Player, Long> {}
// We'll create a custom one for MatchHistory