RUGBY 15v15 STRATEGY BOARD — 31-PLAYER MULTIPLAYER
(1 Host/Coach + 15 Blue Offense + 15 Red Defense)

=========================================================
OPTION 1: FREE ONLINE LINK (EASIEST FOR 31 PHONES)
=========================================================
Works from anywhere — no Wi-Fi IP addresses or firewalls!

1. Create a free account on https://render.com (or https://railway.app).
2. Upload this folder to a free GitHub repository (drag & drop the files).
3. On Render, click "New +" -> "Web Service", connect that repo:
   - Build Command: npm install
   - Start Command: npm start
   - Instance Type: Free
4. Click "Deploy". Render gives you a link like:
   https://rugby-board.onrender.com
5. Text that link to your 31 players. Everyone opens it on their
   phone or laptop, picks Host or their jersey number (1-15 Offense
   or 1-15 Defense), and plays live together!

Tip: Want separate rooms for different teams? Just add ?room=TEAM1
or ?room=PRACTICE to the end of the URL!


=========================================================
OPTION 2: RUN ON YOUR OWN LAPTOP (SAME WI-FI ROOM)
=========================================================
1. Install Node.js (LTS) from https://nodejs.org (one-time setup).
2. Unzip this folder somewhere easy (like your Desktop).
3. Open Terminal / Command Prompt inside this folder and run:
      npm install
      npm start
4. You'll see a line like:
      Phones on same Wi-Fi: http://192.168.1.25:3000
5. Have everyone connect to the same Wi-Fi and open that exact
   link in their phone or laptop browser.
