# SOCIAL LIVE TRA LA LA

Aplicație web MVP rulabilă local, pentru telefon și calculator.

## Ce funcționează în această versiune
- creare cont și autentificare (parole hash-uite);
- profil de bază și listă de utilizatori;
- pornire LIVE cu camera și microfonul;
- listă de transmisiuni LIVE și conectare ca spectator;
- semnalizare WebRTC pentru video/audio între gazdă și spectatori;
- chat în timp real în fiecare LIVE;
- mesaj scris afișat peste imaginea camerei gazdei;
- interfață adaptivă pentru mobil și desktop.

## Pornire
Ai nevoie de Node.js 18 sau mai nou.

1. Dezarhivează proiectul.
2. Deschide terminalul în folderul proiectului.
3. Rulează `npm install`.
4. Rulează `npm start`.
5. Deschide `http://localhost:3000`.

Camera funcționează pe `localhost` sau pe un domeniu servit prin HTTPS. Pentru test pe două dispozitive, publică aplicația pe un server cu HTTPS și setează `JWT_SECRET` la o valoare secretă proprie.

## Important înainte de lansare publică
Aceasta este o bază MVP, nu o platformă gata de producție. WebRTC folosește un server STUN public; pentru conexiuni fiabile prin rețele restrictive este necesar un server TURN. Pentru mulți spectatori simultan este necesar un server media SFU (de exemplu LiveKit/mediasoup), plus moderare, raportare, recuperare parolă, verificare e-mail/telefon, politici de confidențialitate, backup, rate limiting, protecție anti-abuz și găzduire scalabilă. Datele utilizatorilor sunt stocate în `data.json` pe serverul local.
