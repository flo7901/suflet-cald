# Rugăciuni Puternice

Carte digitală cu 20 de rugăciuni inspirate din 20 de Psalmi. `index.html` este cartea care se răsfoiește, `rugaciuni-puternice.pdf` este varianta A4 pentru trimis sau tipărit.

Ca să schimbi textul: editează `sursa/rugaciuni.json` sau `sursa/versete.json`, apoi rulează `node sursa/construieste.cjs` (cere Playwright și Python cu Pillow).

Versetele sunt din traducerea Cornilescu, comparate cu textul de la api.getbible.net. Răsfoirea folosește page-flip 2.0.7 (MIT). Fonturile sunt Kalam și Berkshire Swash (OFL).
