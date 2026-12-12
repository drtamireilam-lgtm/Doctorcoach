"""Local native CPU pose inference. No network calls or model downloads."""
import hashlib
from pathlib import Path
import json
import os
import subprocess
import sys

def approved_model(path):
    manifest=json.loads(Path(__file__).with_name("model-manifest.json").read_text())
    limit=max(m["bytes"] for m in manifest["models"])
    with open(path,"rb") as f:
        model=f.read(limit+1)
    digest=hashlib.sha256(model).hexdigest()
    if not any(len(model)==m["bytes"] and digest==m["sha256"] for m in manifest["models"]):
        raise ValueError("Unapproved model artifact")
    return model

def main():
    video, model_path, width, height, duration, *window = sys.argv[1:]
    width, height, duration = int(width), int(height), float(duration)
    start, end, fps = (0.0, duration, 5) if not window else (float(window[0]), float(window[1]), int(window[2]))
    if not (0 <= start < end <= duration and fps in (5, 30)) or (fps == 30 and end - start > 2):
        raise ValueError("Invalid sample window")
    max_frames = min(300, int((end - start) * fps + .999))
    model = approved_model(model_path)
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
               "-vf", f"trim=start={start}:end={end},setpts=PTS-STARTPTS,fps={fps},scale={width}:{height},setsar=1",
               "-frames:v", str(max_frames),
               "-pix_fmt", "rgb24", "-f", "rawvideo", "-"]
    frame_size = width * height * 3
    with PoseLandmarker.create_from_options(options) as landmarker:
        proc = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        try:
            for i in range(max_frames):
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
                print(json.dumps({"t": start + i / fps, "poses": poses}, allow_nan=False), flush=True)
            if proc.wait(timeout=30):
                raise ValueError("Decoder error")
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait()

if __name__ == "__main__":
    main()
