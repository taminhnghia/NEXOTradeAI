# NEXO Trade AI V5.7.2
Dashboard paper-trading for research using public Bitget market data. Does not transmit live exchange orders.
## Deploy Vercel
Import this private GitHub repository, branch main. Name: nexotradeai. Framework: Other. Root: repository root. Build Command: none. Output Directory: public. No environment variables required for this static release. Vercel assigns the domain if available.
## Features
Collapsible sidebar, compact toolbar and a sticky one-screen order rail with optional advanced settings, draggable and resizable indicator panes, shared historical panning across price/RSI/MFI/MACD/Volume, horizontal and vertical zoom, fade-on-hover candle metadata overlay, Supertrend BUY/SELL markers, manual paper SL/TP and in-app notifications. Drag chart horizontally in either direction: left creates blank future space (up to 80% of the visible range), right browses past candles. No synthetic candles are created; scroll to zoom; Shift+scroll on price chart or drag price axis for vertical scale; use Hiện tại or double-click to reset.
## Storage and safety
Trading journal and chart settings use local browser storage. Refreshing or changing domains does not migrate local data. Paper-only, no credentials, no live orders. Isolated/Cross is a single-position model: isolated uses reserved margin, cross uses available realized wallet balance as liquidation collateral; both retain initial margin requirements and session risk limits. Calculation is approximate (0.5% maintenance, no funding or exchange tiers). Fibonacci, technical analysis, BOT safety/statistics, BOT settings and market quotes each have a direct sidebar page; the manual ticket collapses. Public data availability depends on exchange API and browser connectivity. BOT stops opening new positions after two consecutive closed-cycle losses, but performance is not guaranteed. Indicators are research signals, not proven profitability.
Neon schema is prepared only, not applied or connected. Do not add API keys or DATABASE_URL to public/.
## Verification
Run `npm test` for calculation, risk and layout tests. Browser end-to-end interaction and Vercel deployment are not yet verified.
