"""Local native CPU pose inference. No network calls or model downloads."""
import hashlib
import json
import os
import subprocess
import sys

MODEL_SHA = "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a"

def main():
    video, model_path, width, height, duration = sys.argv[1:]
    width, height, duration = int(width), int(height), float(duration)
    with open(model_path, "rb") as f:
        model = f.read(5_777_747)
    if len(model) != 5_777_746 or hashlib.sha256(model).hexdigest() != MODEL_SHA:
        raise ValueError("Unapproved model artifact")
    import mediapipe as mp
    import numpy as np
    from mediapipe.tasks.python import BaseOptions
    from mediapipe.tasks.python.vision import PoseLandmarker, PoseLandmarkerOptions, RunningMode
    options = PoseLandmarkerOptions(
        base_options=BaseOptions(model_asset_buffer=model, delegate=BaseOptions.Delegate.CPU),
        running_mode=RunningMode.IMAGE, num_poses=5,
        min_pose_detection_confidence=.6, min_pose_presence_confidence=.6)
    command = ["ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe",
               "-i", video, "-map", "0:v:0", "-an", "-sn",
               "-vf", f"fps=5,scale={width}:{height},setsar=1",
               "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]
    frame_size = width * height * 3
    with PoseLandmarker.create_from_options(options) as landmarker:
        proc = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        try:
            for i in range(min(300, int(duration * 5 + .999))):
                raw = proc.stdout.read(frame_size)
                if not raw:
                    break
                if len(raw) != frame_size:
                    raise ValueError("Incomplete decoded frame")
                rgb = np.frombuffer(raw, dtype=np.uint8).reshape(height, width, 3)
                result = landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb))
                poses = [[{"x": p.x, "y": p.y, "z": p.z,
                           "visibility": p.visibility, "presence": p.presence}
                          for p in pose] for pose in result.pose_landmarks]
                print(json.dumps({"t": i / 5, "poses": poses}, allow_nan=False), flush=True)
            if proc.wait(timeout=30):
                raise ValueError("Decoder error")
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait()

if __name__ == "__main__":
    main()
