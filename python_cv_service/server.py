from flask import Flask, request # <-- IMPORT 'request'
from flask_socketio import SocketIO, emit
import cv2
import numpy as np
import base64
import mediapipe as mp
import random
import time
from enum import Enum
import eventlet

eventlet.monkey_patch()

app = Flask(__name__)
socketio = SocketIO(
    app, 
    cors_allowed_origins="*", 
    async_mode='eventlet',
    ping_timeout=60,
    ping_interval=25,
    max_http_buffer_size=1e8  # 100MB buffer for large frames
)

mp_hands = mp.solutions.hands
mp_drawing = mp.solutions.drawing_utils
mp_drawing_styles = mp.solutions.drawing_styles
# Optimized for speed: lower thresholds, reduced complexity
hands = mp_hands.Hands(
    static_image_mode=False,
    max_num_hands=2,
    min_detection_confidence=0.5,  # Lowered for faster detection
    min_tracking_confidence=0.3,   # Lowered for smoother tracking
    model_complexity=0             # Use fastest model
)

class GameState(Enum):
    START_SCREEN = 1
    TOSS_CALL = 2
    TOSS_PLAYER_CHOICE = 3
    TOSS_RESULT = 4
    PLAYER_BATTING = 5
    AI_BATTING = 6
    INNING_BREAK = 7
    BALL_COOLDOWN = 8
    GAME_OVER = 9

game_sessions = {}
# Frame throttling for annotated frames to reduce lag
last_annotated_frame_time = {}
# Frame caching to avoid redundant processing
frame_cache = {}

# (The decode_gesture function remains the same)
def decode_gesture(hand_landmarks, handedness):
    tip_ids = [4, 8, 12, 16, 20]
    finger_status = [0, 0, 0, 0, 0]
    for i in range(1, 5):
        if hand_landmarks.landmark[tip_ids[i]].y < hand_landmarks.landmark[tip_ids[i] - 2].y:
            finger_status[i] = 1
    is_right_hand = handedness.classification[0].label == 'Right'
    if is_right_hand:
        if hand_landmarks.landmark[tip_ids[0]].x < hand_landmarks.landmark[tip_ids[0] - 2].x:
            finger_status[0] = 1
    else:
        if hand_landmarks.landmark[tip_ids[0]].x > hand_landmarks.landmark[tip_ids[0] - 2].x:
            finger_status[0] = 1
    if finger_status == [0, 1, 0, 0, 0]: return 1
    elif finger_status == [0, 1, 1, 0, 0]: return 2
    elif finger_status == [0, 1, 1, 1, 0]: return 3
    elif finger_status == [0, 1, 1, 1, 1]: return 4
    elif finger_status == [1, 1, 1, 1, 1]: return 5
    elif finger_status == [1, 0, 0, 0, 0]: return 6
    elif finger_status == [1, 1, 0, 0, 0]: return 7
    elif finger_status == [1, 1, 1, 0, 0]: return 8
    elif finger_status == [0, 0, 0, 0, 1]: return 9
    elif sum(finger_status) == 0: return 10
    else: return 0

def initialize_game_state():
    return {
        "current_state": GameState.START_SCREEN.name,
        "status_message": "Show 5 to begin the toss",
        "instruction_message": "Hold up 5 fingers to start the game!",
        "player_score": 0,
        "ai_score": 0,
        "player_runs_this_inning": 0,
        "ai_runs_this_inning": 0,
        "current_innings": 1,
        "player_batting_first": True,
        "target_score": None,
        "timer_start_time": 0,
        "timer_duration": 0,
        "timer_remaining": 0,
        "next_state": None,
        "last_player_choice": -1,
        "last_ai_choice": -1,
        "last_event_message": "",
        "break_summary": "",
        "toss_player_call": None,
        "toss_coin_result": None,
        "toss_winner": None,
        "ai_toss_choice": None,
        "winner": None,
    }

def reset_match(gs):
    gs["player_score"] = 0
    gs["ai_score"] = 0
    gs["player_runs_this_inning"] = 0
    gs["ai_runs_this_inning"] = 0
    gs["current_innings"] = 1
    gs["target_score"] = None
    gs["timer_start_time"] = 0
    gs["timer_duration"] = 0
    gs["timer_remaining"] = 0
    gs["next_state"] = None
    gs["last_player_choice"] = -1
    gs["last_ai_choice"] = -1
    gs["last_event_message"] = ""
    gs["break_summary"] = ""
    gs["winner"] = None
    gs["player_batting_first"] = True
    gs["toss_player_call"] = None
    gs["toss_coin_result"] = None
    gs["toss_winner"] = None
    gs["ai_toss_choice"] = None
    gs["instruction_message"] = ""

def start_player_innings(gs, *, first: bool):
    gs["current_state"] = GameState.PLAYER_BATTING.name
    gs["last_event_message"] = ""
    gs["last_player_choice"] = -1
    gs["last_ai_choice"] = -1
    gs["player_runs_this_inning"] = 0
    gs["timer_start_time"] = 0
    gs["timer_duration"] = 0
    gs["timer_remaining"] = 0
    if first:
        gs["current_innings"] = 1
        gs["status_message"] = "You are batting first! Show a number between 1 and 10."
        gs["instruction_message"] = "🏏 Your innings begins! Pick your shots wisely."
    else:
        gs["current_innings"] = 2
        target = gs.get("target_score")
        if target:
            gs["status_message"] = f"Chasing {target - 1} runs. Need {target} total to win."
            gs["instruction_message"] = f"🎯 Chase mode! You need {target - gs['player_runs_this_inning']} more runs to win."
        else:
            gs["status_message"] = "Chase time! Show a number between 1 and 10."
            gs["instruction_message"] = "🎯 Chase the target! Show your batting skills."

def start_ai_innings(gs, *, first: bool):
    gs["current_state"] = GameState.AI_BATTING.name
    gs["last_event_message"] = ""
    gs["last_player_choice"] = -1
    gs["last_ai_choice"] = -1
    gs["ai_runs_this_inning"] = 0
    gs["timer_start_time"] = 0
    gs["timer_duration"] = 0
    gs["timer_remaining"] = 0
    if first:
        gs["current_innings"] = 1
        gs["status_message"] = "AI is batting first. Show 1-10 to bowl."
        gs["instruction_message"] = "🥎 AI is batting! Bowl tight and take the wicket."
    else:
        gs["current_innings"] = 2
        target = gs.get("target_score")
        if target:
            gs["status_message"] = f"Defend {target - 1}. AI needs {target} to win."
            gs["instruction_message"] = f"🛡️ Defend your total! Stop AI from scoring {target - gs['ai_runs_this_inning']} more runs."
        else:
            gs["status_message"] = "AI chase underway. Keep the pressure with your deliveries."
            gs["instruction_message"] = "🛡️ Defend your score! Bowl accurately to stop the AI."

def set_ball_cooldown(gs, *, next_state: GameState, message: str, now: float):
    gs["current_state"] = GameState.BALL_COOLDOWN.name
    gs["timer_start_time"] = now
    gs["timer_duration"] = 2.0
    gs["timer_remaining"] = 2.0
    gs["next_state"] = next_state.name
    gs["status_message"] = message
    gs["instruction_message"] = "Get ready for the next ball..."

def set_inning_break(gs, *, next_state: GameState, summary: str, message: str, now: float):
    gs["current_state"] = GameState.INNING_BREAK.name
    gs["timer_start_time"] = now
    gs["timer_duration"] = 5.0
    gs["timer_remaining"] = 5.0
    gs["next_state"] = next_state.name
    gs["break_summary"] = summary
    gs["status_message"] = message
    gs["instruction_message"] = "Innings break in progress..."

def declare_winner(gs, *, winner: str, message: str, summary: str = ""):
    gs["winner"] = winner
    gs["status_message"] = message
    gs["break_summary"] = summary or gs.get("break_summary", "")
    gs["current_state"] = GameState.GAME_OVER.name

def handle_player_batting_turn(gs, player_choice: int, now: float):
    if player_choice not in range(1, 11):
        return

    ai_choice = random.randint(1, 10)
    gs["last_player_choice"], gs["last_ai_choice"] = player_choice, ai_choice

    chasing = gs.get("current_innings", 1) == 2 and not gs.get("player_batting_first", True)

    if player_choice == ai_choice:
        gs["last_event_message"] = f"OUT! You showed {player_choice} and AI matched it."
        gs["player_score"] = gs["player_runs_this_inning"]
        if not chasing:
            gs["target_score"] = gs["player_score"] + 1
            summary = f"You posted {gs['player_score']} runs. AI needs {gs['target_score']} to win."
            set_inning_break(
                gs,
                next_state=GameState.AI_BATTING,
                summary=summary,
                message="First innings complete. AI batting in 5 seconds…",
                now=now,
            )
            gs["current_innings"] = 2
            gs["ai_runs_this_inning"] = 0
        else:
            target = gs.get("target_score") or 0
            if gs["player_score"] >= target:
                declare_winner(gs, winner="PLAYER", message="You chased it! Show 5 to play again.", summary=f"Victory by {gs['player_score'] - (target - 1)} run(s).")
            else:
                runs_short = target - gs["player_score"]
                declare_winner(gs, winner="AI", message=f"All out! You fell short by {runs_short} run(s). Show 5 to restart.", summary=f"You finished on {gs['player_score']} runs.")
        return

    gs["player_runs_this_inning"] += player_choice
    gs["last_event_message"] = f"You scored {player_choice} while AI chose {ai_choice}."

    if chasing:
        target = gs.get("target_score") or 0
        runs_needed = target - gs["player_runs_this_inning"]
        if runs_needed <= 0:
            gs["player_score"] = gs["player_runs_this_inning"]
            declare_winner(gs, winner="PLAYER", message="You sealed the chase! Show 5 to play again.", summary=f"Won by {gs['player_runs_this_inning'] - (target - 1)} run(s).")
            return
        else:
            message = f"Need {runs_needed} more run(s)."
    else:
        message = f"You scored {player_choice}! Stay sharp."

    set_ball_cooldown(gs, next_state=GameState.PLAYER_BATTING, message=message, now=now)

def handle_ai_batting_turn(gs, player_choice: int, now: float):
    if player_choice not in range(1, 11):
        return

    ai_choice = random.randint(1, 10)
    gs["last_player_choice"], gs["last_ai_choice"] = player_choice, ai_choice

    chasing = gs.get("current_innings", 1) == 2 and gs.get("player_batting_first", True)

    if player_choice == ai_choice:
        gs["last_event_message"] = f"WICKET! You matched AI's {ai_choice}."
        gs["ai_score"] = gs["ai_runs_this_inning"]
        if not chasing:
            gs["target_score"] = gs["ai_score"] + 1
            summary = f"AI posted {gs['ai_score']} runs. Target is {gs['target_score'] - 1}."
            set_inning_break(
                gs,
                next_state=GameState.PLAYER_BATTING,
                summary=summary,
                message="Your chase begins in 5 seconds…",
                now=now,
            )
            gs["current_innings"] = 2
            gs["player_runs_this_inning"] = 0
        else:
            target = gs.get("target_score") or 0
            if gs["ai_score"] >= target:
                declare_winner(gs, winner="AI", message="AI chased it down! Show 5 to play again.", summary=f"AI finished on {gs['ai_score']} runs.")
            else:
                margin = (target - 1) - gs["ai_score"]
                declare_winner(gs, winner="PLAYER", message=f"You defended it! Won by {margin} run(s). Show 5 to restart.", summary=f"AI all out for {gs['ai_score']}.")
        return

    gs["ai_runs_this_inning"] += ai_choice
    gs["last_event_message"] = f"AI scored {ai_choice} while you threw {player_choice}."

    if chasing:
        target = gs.get("target_score") or 0
        remaining = target - gs["ai_runs_this_inning"]
        if remaining <= 0:
            gs["ai_score"] = gs["ai_runs_this_inning"]
            declare_winner(gs, winner="AI", message="AI reached the target! Show 5 to play again.", summary=f"AI won by {gs['ai_runs_this_inning'] - (target - 1)} run(s).")
            return
        else:
            message = f"AI needs {remaining} more run(s)."
    else:
        message = f"AI scored {ai_choice}. Keep the pressure on!"

    set_ball_cooldown(gs, next_state=GameState.AI_BATTING, message=message, now=now)

@socketio.on('connect')
def handle_connect():
    # FIXED: Get the session ID from the request context
    sid = request.sid
    print(f"Client connected with session ID: {sid}")
    game_sessions[sid] = initialize_game_state()
    emit('state_change', game_sessions[sid])

@socketio.on('frame')
def handle_frame(data):
    sid = request.sid
    gs = game_sessions.get(sid)
    if not gs:
        return

    img_data = base64.b64decode(data.split(',')[1])
    nparr = np.frombuffer(img_data, np.uint8)
    frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    
    # Resize frame for faster processing (optional - reduces accuracy slightly)
    height, width = frame.shape[:2]
    if width > 640:  # Only resize if frame is large
        scale = 640 / width
        new_width, new_height = 640, int(height * scale)
        frame = cv2.resize(frame, (new_width, new_height), interpolation=cv2.INTER_LINEAR)
    
    # Flip frame horizontally for mirror effect to match webcam view
    frame = cv2.flip(frame, 1)

    rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    results = hands.process(rgb_frame)
    
    # Draw hand landmarks on the frame for visual feedback
    annotated_frame = frame.copy()
    player_choice = 0
    if results.multi_hand_landmarks:
        for hand_num, hand_landmarks in enumerate(results.multi_hand_landmarks):
            handedness = results.multi_handedness[hand_num]
            player_choice = decode_gesture(hand_landmarks, handedness)
            
            # Draw hand landmarks and connections
            mp_drawing.draw_landmarks(
                annotated_frame,
                hand_landmarks,
                mp_hands.HAND_CONNECTIONS,
                mp_drawing_styles.get_default_hand_landmarks_style(),
                mp_drawing_styles.get_default_hand_connections_style()
            )
    
    # Send annotated frame back to client (optimized for low latency)
    current_time = time.time()
    sid = request.sid
    last_frame_time = last_annotated_frame_time.get(sid, 0)
    
    # Aggressive: Send annotated frame every 50ms for smooth tracking
    if current_time - last_frame_time > 0.05:
        # Use lower compression for speed, higher quality
        _, buffer = cv2.imencode('.jpg', annotated_frame, [
            cv2.IMWRITE_JPEG_QUALITY, 60,  # Reduced quality for speed
            cv2.IMWRITE_JPEG_OPTIMIZE, 1   # Optimize encoding
        ])
        annotated_frame_base64 = base64.b64encode(buffer).decode('utf-8')
        emit('annotated_frame', f'data:image/jpeg;base64,{annotated_frame_base64}')
        last_annotated_frame_time[sid] = current_time

    now = time.time()
    state = GameState[gs["current_state"]]

    # Timer-driven transitions first
    if state == GameState.BALL_COOLDOWN:
        cooldown_elapsed = now - gs.get("timer_start_time", 0)
        gs["timer_remaining"] = max(0, gs.get("timer_duration", 2.0) - cooldown_elapsed)
        if cooldown_elapsed < 2.0:
            emit('state_change', gs)
            return
        next_state_name = gs.get("next_state") or GameState.PLAYER_BATTING.name
        gs["current_state"] = next_state_name
        gs["timer_start_time"] = 0
        gs["timer_duration"] = 0
        gs["timer_remaining"] = 0
        gs["next_state"] = None
        gs["last_player_choice"], gs["last_ai_choice"] = -1, -1
        if next_state_name == GameState.PLAYER_BATTING.name:
            gs["status_message"] = "Your turn! Show a number between 1 and 10."
            gs["instruction_message"] = "🏏 Ready to bat! Pick your number."
        elif next_state_name == GameState.AI_BATTING.name:
            gs["status_message"] = "Ball now! Show a number between 1 and 10."
            gs["instruction_message"] = "🥎 Bowl to the AI! Choose your delivery."
        state = GameState[next_state_name]

    if state == GameState.INNING_BREAK:
        break_elapsed = now - gs.get("timer_start_time", 0)
        gs["timer_remaining"] = max(0, gs.get("timer_duration", 5.0) - break_elapsed)
        if break_elapsed < 5.0:
            emit('state_change', gs)
            return
        next_state_name = gs.get("next_state")
        gs["timer_start_time"] = 0
        gs["timer_duration"] = 0
        gs["timer_remaining"] = 0
        gs["next_state"] = None
        gs["last_player_choice"], gs["last_ai_choice"] = -1, -1
        if next_state_name == GameState.PLAYER_BATTING.name:
            start_player_innings(gs, first=False)
        elif next_state_name == GameState.AI_BATTING.name:
            start_ai_innings(gs, first=False)
        state = GameState[gs["current_state"]]

    # Gesture-driven transitions
    if state == GameState.START_SCREEN:
        gs["instruction_message"] = "✋ Show 5 fingers to start the toss!"
        if player_choice == 5:
            reset_match(gs)
            gs["current_state"] = GameState.TOSS_CALL.name
            gs["status_message"] = "Call the toss! Show 1 for odd, 2 for even."
            gs["last_event_message"] = "Toss time!"
            gs["instruction_message"] = "🪙 Toss! Show 1 for ODD or 2 for EVEN"
    elif state == GameState.TOSS_CALL:
        gs["instruction_message"] = "🪙 Call it! Show 1 for ODD, 2 for EVEN"
        if player_choice in (1, 2):
            gs["toss_player_call"] = "ODD" if player_choice == 1 else "EVEN"
            gs["status_message"] = "Show a number (1-10) for the toss."
            gs["last_event_message"] = f"You called {gs['toss_player_call']}."
            gs["current_state"] = GameState.TOSS_PLAYER_CHOICE.name
            gs["instruction_message"] = f"🎲 You called {gs['toss_player_call']}! Now show any number 1-10 for the toss."
    elif state == GameState.TOSS_PLAYER_CHOICE:
        gs["instruction_message"] = f"🎲 Toss time! Show any number 1-10 (You called {gs.get('toss_player_call', 'N/A')})"
        if player_choice in range(1, 11):
            ai_number = random.randint(1, 10)
            gs["ai_toss_choice"] = ai_number
            total = player_choice + ai_number
            parity = "ODD" if total % 2 else "EVEN"
            gs["toss_coin_result"] = parity
            player_call = gs.get("toss_player_call")
            if player_call == parity:
                gs["toss_winner"] = "PLAYER"
                gs["status_message"] = "You won the toss! Show 1 to bat, 2 to bowl."
                gs["last_event_message"] = f"Toss total {total} ({parity}). You won the toss."
                gs["current_state"] = GameState.TOSS_RESULT.name
                gs["instruction_message"] = "🏆 You won! Show 1 to BAT first or 2 to BOWL first"
            else:
                gs["toss_winner"] = "AI"
                ai_decision = random.choice(["BAT", "BOWL"])
                gs["last_event_message"] = f"Toss total {total} ({parity}). AI chose to {ai_decision.lower()} first."
                gs["instruction_message"] = f"🤖 AI won the toss and chose to {ai_decision.upper()} first"
                if ai_decision == "BAT":
                    gs["player_batting_first"] = False
                    start_ai_innings(gs, first=True)
                else:
                    gs["player_batting_first"] = True
                    start_player_innings(gs, first=True)
    elif state == GameState.TOSS_RESULT:
        gs["instruction_message"] = "🏆 Choose your strategy! Show 1 to BAT first, 2 to BOWL first"
        if player_choice in (1, 2):
            if player_choice == 1:
                gs["player_batting_first"] = True
                gs["last_event_message"] = "You chose to bat first."
                gs["instruction_message"] = "🏏 You're batting first! Get ready..."
                start_player_innings(gs, first=True)
            else:
                gs["player_batting_first"] = False
                gs["last_event_message"] = "You chose to bowl first."
                gs["instruction_message"] = "🥎 You're bowling first! Get ready..."
                start_ai_innings(gs, first=True)
    elif state == GameState.PLAYER_BATTING:
        if player_choice in range(1, 11):
            handle_player_batting_turn(gs, player_choice, now)
    elif state == GameState.AI_BATTING:
        if player_choice in range(1, 11):
            handle_ai_batting_turn(gs, player_choice, now)
    elif state == GameState.GAME_OVER:
        gs["instruction_message"] = "🎮 Game over! Show 5 to play again"
        if player_choice == 5:
            reset_match(gs)
            gs["current_state"] = GameState.START_SCREEN.name
            gs["status_message"] = "Show 5 to begin the toss"
            gs["last_event_message"] = "Ready for a rematch!"
            gs["instruction_message"] = "✋ Show 5 fingers to start a new game!"

    emit('state_change', gs)

@socketio.on('disconnect')
def handle_disconnect():
    # FIXED: Get the session ID from the request context
    sid = request.sid
    print(f"Client disconnected: {sid}")
    if sid in game_sessions:
        del game_sessions[sid]

if __name__ == '__main__':
    print("Starting Python CV Service on http://localhost:5000")
    socketio.run(app, host='0.0.0.0', port=5000)