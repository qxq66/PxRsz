# PxRsz

ComfyUI-Paket mit drei Nodes. Aufbau: `__init__.py` (alle Python-Nodes) und `web/px_rsz.js` (alle Frontend-Erweiterungen in einer Datei).

- **Pixel Budget Resize V3 (Flexible)** - ID `PixelBudgetResizeV2`
- **Float Radio Switch** - ID `PxFloatRadioSwitch` (Standard: 2 Eingaenge, bis 20)
- **Auto Reset Int** - ID `PxAutoResetInt` (frueher `AutoResetInt`; alte Workflows muessen die Node neu setzen)

Hinweis: Float Radio Switch und Auto Reset Int brauchen die JS-Datei. Meldet die Browser-Konsole `[PxRsz] Frontend-Erweiterung ... geladen.` nicht, wurde `web/px_rsz.js` nicht geladen (z. B. HTTP 429 vom Tunnel).
