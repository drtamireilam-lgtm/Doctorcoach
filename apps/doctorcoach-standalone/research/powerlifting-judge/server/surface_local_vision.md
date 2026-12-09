# Local vision prototype (research only)

This route avoids the external vision API. It starts a reviewed, separately installed llama.cpp multimodal server using local artifacts only and binds to loopback. No model downloads or paid services are performed. A trusted package and an offline/network-isolated local runtime are prerequisites; checking hashes detects unintended file changes, not model quality or package trust.

Example candidate packages: a compatible compact SmolVLM2 or Qwen vision model paired with its architecture-specific GGUF multimodal projector. These are candidates only: the model must support image inputs, strict JSON schema and a 16K context on the selected CPU runtime. No model has been installed or evaluated here; no recommendation of anatomical accuracy is implied.

Use an approved package of the executable, weights, projector, and required runtime libraries. Keep it outside Git. Build a private manifest with schema `dc-local-vision-package-v1`, `modelId` (safe unique alias), and `binary`, `weights`, `projector` objects each containing `file` (basename in package root), `bytes`, and verified `sha256`. The manifest should be prepared from an independently trusted release or approved package, not arbitrary files.

After actual local model installation and verification:
```
python server/surface_local_vision.py PRIVATE_MANIFEST.json LOCAL_PACKAGE_ROOT PRIVATE_SOURCE.mp4 PRIVATE_SCAN_PLAN.json PRIVATE_CANDIDATES.json
```
The output is source-bound v2 research candidates compatible with frame and clip evaluators. Never send private clips or labels to public CI. The synthetic server tests only exercise transport, schema and provenance, not recognition or actual llama.cpp compatibility. Before any LAB release, perform real blinded independent holdout evaluation and rendering checks.
