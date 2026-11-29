# Third-party assets

MediaPipe is a Google AI Edge project. The separately distributed unchanged browser SDK and model are third-party works:
- @mediapipe/tasks-vision 0.10.21; npm package states Apache-2.0. Source tarball https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.21.tgz (SHA-256 343736570f433c0100ffc360dbe70f09cc502a5fc573f5cd95954692edc9cfde). Included original README and package metadata.
- Pose Landmarker Lite float16/1 model bundle. https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task (SHA-256 59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a). Official model documentation https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker points to https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-Lite (Apache-2.0).
- Apache-2.0 text accompanies distributed assets. No modifications to SDK or model. Separate Python test environment uses mediapipe 0.10.32 and is not redistributed.

DoctorCoach code is separate from these assets. No video or participant dataset is included.
