# ¿Quién sabe más del Nigga? — Cumpleaños de Vlad Preciado

Trivia interactiva estilo **Kahoot** con **20 preguntas continuas** (sin rondas ni eliminaciones), registro libre de jugadores con apodo de hasta **16 caracteres**, puntuación automática por velocidad y podio final animado.

Funciona en **dos modos** usando el mismo motor:
1. **Vercel Serverless (`/api/game`)** — ideal para compartir un link público en internet sin mantener un servidor encendido (recomendado conectar **Upstash Redis** gratis desde Vercel Storage).
2. **Servidor local / VPS (`server.js` con Socket.IO)** — ideal para jugarlo por red Wi-Fi local (LAN) o en un VPS/Railway/Render/Coolify.

---

## Características

- **Login libre (máx. 16 caracteres):** cada invitado entra con su apodo sin contraseñas ni equipos fijos. Permite reconexión automática si se recarga el celular y bloquea nombres duplicados.
- **20 preguntas continuas:** cargadas en `data/questions.json` con 25 segundos por pregunta, cierre automático cuando todos responden y sin filtros ni spoilers mientras el reloj corre.
- **Puntuación estilo Kahoot:** `500` puntos base + hasta `500` puntos extra por velocidad (`500–1000` pts por acierto), contador de rachas y gráfico de distribución de votos al revelar cada respuesta.
- **Podio final animado:** pantalla de proyección con enlace de ingreso dinámico (`/play`), ranking parcial tras cada pregunta y podio 1.º / 2.º / 3.º con confeti al terminar.
- **Panel de moderador (`/admin`):** control de las 20 preguntas, editor en vivo (crear/editar/eliminar), expulsión de jugadores, reinicio suave (solo puntajes) o completo (sala vacía).

---

## Vistas

| Vista | Ruta | Uso |
| :--- | :--- | :--- |
| **Inicio / Hub** | `/` | Selector rápido de rol. |
| **Jugador (Móvil)** | `/play` | Ingreso con apodo (máx. 16 caracteres) y botones A–D estilo Kahoot. |
| **Proyección (TV)** | `/display` | Sala en vivo, pregunta, barra de votos, ranking y podio final. |
| **Moderador** | `/admin` | Control total de la trivia (clave por defecto: `Vlad2026`). |

---

## Despliegue en Vercel (Paso a paso)

1. Ve a [vercel.com/new](https://vercel.com/new) e importa el repositorio **`VladDracula2312/TheNiggaAboveAll`**.
   - Vercel detecta automáticamente `vercel.json` (`outputDirectory: public` y funciones serverless en `api/*.js`).
2. **Recomendado (estado compartido entre todos los celulares):**
   - Dentro del proyecto en Vercel, ve a **Storage → Create Database → Upstash Redis** (plan gratuito).
   - Conéctalo al proyecto: Vercel agrega automáticamente `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN` (también soporta `KV_REST_API_URL` / `KV_REST_API_TOKEN`).
3. *(Opcional)* En **Settings → Environment Variables**, agrega:
   - `ADMIN_PASSWORD` = tu contraseña secreta para `/admin` (si no la defines, usa `Vlad2026`).
4. Haz **Redeploy** si agregaste variables o conectaste Redis después del primer deploy.

> **Nota:** Sin Redis conectado, Vercel usa memoria por instancia (solo sirve para pruebas rápidas de un solo usuario). Con **Upstash Redis** gratis, todos los jugadores comparten estado y puntajes en tiempo real de forma estable.

---

## Uso local (Red Wi-Fi / LAN)

```bash
npm install
npm start
```

Al iniciar, la consola mostrará la IP local (ej. `http://192.168.1.10:3000/play`) para que todos entren desde sus celulares en el mismo Wi-Fi.

## Pruebas automáticas

```bash
npm test
```

Ejecuta pruebas end-to-end tanto para el servidor **Socket.IO** como para el endpoint **Vercel Serverless (`/api/game`)**: validación de apodos (vacío, 16 y 17 caracteres, duplicados), anti-spoiler, cierre automático, distribución de votos, puntaje por velocidad, podio final, expulsiones, reinicios y CRUD de preguntas.
