# Website Weissenberge

Website Weissenberge on [weissenberge.linoo.ch](https://weissenberge.linoo.ch) shows pictures from the vacation-house webcam and the current outdoor temperature.

## Deployment

### GitHub Action

With the [Dockerfile](Dockerfile) and the [GitHub Action](.github/workflows/publish-ghcr.yaml), an image is built and pushed to the GitHub Container Registry.

### Docker Compose

The site runs as one container on Lino's Docker Ubuntu server (via Portainer). Pull the image again to update.

```yaml
version: "3"
services:
  web:
    image: ghcr.io/surmatik/webseite-weissenberge:latest
    ports:
      - "3002:3000"
    environment:
      NODE_ENV: production
      DB_USER: ${DB_USER}
      DB_HOST: ${DB_HOST}
      DB_NAME: ${DB_NAME}
      DB_PASSWORD: ${DB_PASSWORD}
      DB_PORT: ${DB_PORT}
```

Environment variables:

- `NODE_ENV` – usually `production`
- `DB_USER`, `DB_HOST`, `DB_NAME`, `DB_PASSWORD`, `DB_PORT` – PostgreSQL for the webcam gallery
- `PORT` – optional, defaults to `3000`
- `WEATHER_LAT`, `WEATHER_LON`, `WEATHER_ELEVATION` – optional overrides for the Open-Meteo forecast location
- `WEATHER_SENSOR_FILE` – optional path to the read-only Home Assistant outdoor temperature export

## Local development

Requirements: Node.js 18+ and npm.

1. Clone the repository and install dependencies:

```bash
git clone https://github.com/surmatik/lino-web-weissenbergelinooch.git
cd lino-web-weissenbergelinooch
npm install
```

2. Create a `.env` file with the database credentials (same names as above).

3. Start the server:

```bash
npm start
```

Open [http://localhost:3000](http://localhost:3000).

## Raspberry Pi webcam capture

The holiday-house camera runs on **lino-home-weissenberge-pi-webcam-01**. Capture and retention live under [`pi-webcam/`](pi-webcam/) (systemd timers, not cron). See [docs/webcam-pi-setup.md](docs/webcam-pi-setup.md) for the 08:00–17:00 window, folder layout, retention policy, and install steps.
