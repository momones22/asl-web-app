# Media attributions

## Learn ASL glyphs

The high-resolution media under `frontend/public/learn-asl/hires/` is generated from glyph PNGs published by the [`dxiv/gloss`](https://github.com/dxiv/gloss) project under the MIT License.

That project documents its alphabet and number glyphs as crops derived from Wikimedia Commons' public-domain [Gallaudet ASL alphabet chart](https://commons.wikimedia.org/wiki/File:Asl_alphabet_gallaudet.svg). Word and phrase images in this project are newly composed fingerspelling sequences made from those glyphs; they are not representations of lexical-sign motion.

Generation is reproducible with:

```powershell
python scripts/generate_learn_asl_assets.py
```
