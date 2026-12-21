# Models (G1–G3)

- **CLIP ViT-B/32** (openai/clip-vit-base-patch32): MIT licence
- **SigLIP** (google/siglip-base-patch16-224): Apache 2.0
- **YOLOv8-seg** (Ultralytics): AGPL-3.0. Fine for an open academic project, but a closed or
  commercial product would need an Ultralytics Enterprise licence or another detector.
- **EfficientNet-B0** (torchvision): BSD-3-Clause

Written 2026-11-22 from known licences. **Re-check each one against its model card** when the model
is downloaded (Phase 2 / 3).

## Decision 2026-11-23: YOLOv8n-seg (Ultralytics) for the food detector

**Licence: AGPL-3.0** (https://github.com/ultralytics/ultralytics/blob/main/LICENSE). Approved
for this **academic, non-commercial** project.
- AGPL requires the source of a networked service using the model to be available. The project
  repository is that source.
- **A commercial or closed release** would need an Ultralytics Enterprise licence, or a detector
  with a permissive licence.
