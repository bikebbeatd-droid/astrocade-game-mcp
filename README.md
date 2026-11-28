# Astrocade Game MCP

Remote MCP server using Playwright + Chromium to inspect and control browser games.

## Tools
- `open_game` — open an HTTP/HTTPS game URL
- `get_game_status` — title, URL, ready state, visible text
- `press_key` — W/A/S/D, Space, arrow keys, etc.
- `click_screen` — click viewport coordinates
- `move_mouse` — move pointer for camera-look controls
- `take_screenshot` — return a screenshot image
- `inspect_page` — inspect canvases, buttons, links, viewport

## Deploy on Render
1. Create a Web Service from this GitHub repository.
2. Use the settings in `render.yaml`, or:
   - Build: `npm install && npx playwright install --with-deps chromium`
   - Start: `npm start`
3. Set a private `MCP_API_KEY` environment variable in Render.
4. Test `https://YOUR-SERVICE.onrender.com/health`.
5. MCP endpoint: `https://YOUR-SERVICE.onrender.com/mcp`.

## Security
Keep `MCP_API_KEY` private. Never commit it to GitHub or send it in chat.

## Limitations
- Render free instances may sleep and may not have enough memory for Chromium.
- Some games block headless browsers, require login, or depend on WebGL features unavailable in hosted Chromium.
- Deploying the server does not automatically connect it to ChatGPT; custom MCP access depends on the ChatGPT plan and connector settings.
