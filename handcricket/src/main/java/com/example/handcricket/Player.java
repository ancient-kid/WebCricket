// src/main/java/com/example/handcricket/Player.java
package com.example.handcricket;

import org.springframework.data.annotation.Id;

public record Player(@Id Long id, String name) {}