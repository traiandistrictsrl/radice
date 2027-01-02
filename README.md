# Radice

Prototipo di app di allenamento integrato: forza in palestra, valutazione funzionale di ispirazione osteopatica, qigong, tai chi, yoga e respirazione, con il coach **Valerio**.

- PWA installabile, funziona offline, dati salvati sul dispositivo.
- Valerio dal vivo: stima della postura sul telefono con MediaPipe Pose Landmarker (modello e runtime in `vendor/`), conteggio ripetizioni, angoli e correzioni vocali in italiano. Nessuna immagine lascia il dispositivo.
- Controllo postura: MediaPipe Hand Landmarker (Google, Apache 2.0, `vendor/hand_landmarker.task`) per la rotazione delle mani a riposo, sagoma del corpo per la curva del dorso, prova di rotazione esterna a gomito piegato.
- Bilanciere (`bar.js`): in squat, panca e stacco segue il disco visto di lato, disegna la traiettoria, misura la velocità di salita e avvisa quando il calo supera la soglia scelta.
- Allenamento a voce: si dice a Valerio quanto tempo si ha e cosa allenare (“30 minuti, spalle e bicipiti”), lui costruisce la sessione nell’app e la modifica parlando. Funziona sul telefono, senza servizi esterni oltre alla dettatura del browser.
- Valerio in ascolto (`coach.js`): in seduta e con la fotocamera il microfono resta aperto, si chiede “Valerio, come miglioro?” a metà serie e risponde sui dati di quella serie. La trascrizione usa la dettatura del browser.

Non è un dispositivo medico e non sostituisce un professionista sanitario.

## Crediti
- Mappa dei muscoli: poligoni da [react-body-highlighter](https://github.com/giavinh79/react-body-highlighter) (licenza MIT, © 2020 GV79).
- Lettura dell'esportazione di Health Connect: [sql.js](https://github.com/sql-js/sql.js) (licenza MIT, in `vendor/sql/`).
