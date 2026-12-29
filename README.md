# Radice

Prototipo di app di allenamento integrato: forza in palestra, valutazione funzionale di ispirazione osteopatica, qigong, tai chi, yoga e respirazione, con il coach **Valerio**.

- PWA installabile, funziona offline, dati salvati sul dispositivo.
- Valerio dal vivo: stima della postura sul telefono con MediaPipe Pose Landmarker (modello e runtime in `vendor/`), conteggio ripetizioni, angoli e correzioni vocali in italiano. Nessuna immagine lascia il dispositivo.
- Controllo postura: MediaPipe Hand Landmarker (Google, Apache 2.0, `vendor/hand_landmarker.task`) per la rotazione delle mani a riposo, sagoma del corpo per la curva del dorso, prova di rotazione esterna a gomito piegato.
- Bilanciere (`bar.js`): in squat, panca e stacco segue il disco visto di lato, disegna la traiettoria, misura la velocità di salita e avvisa quando il calo supera la soglia scelta.

Non è un dispositivo medico e non sostituisce un professionista sanitario.

## Crediti
- Mappa dei muscoli: poligoni da [react-body-highlighter](https://github.com/giavinh79/react-body-highlighter) (licenza MIT, © 2020 GV79).
- Lettura dell'esportazione di Health Connect: [sql.js](https://github.com/sql-js/sql.js) (licenza MIT, in `vendor/sql/`).
