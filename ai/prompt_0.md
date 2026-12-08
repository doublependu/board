

Make the following board games
1. backgammon
2. checkers
3. go
    - this should have a few small / mini board options for fast games
4. connect 5
    - use the same board as go
5. chinese chess

Each game should have its own folder and its own cloudflare deployment, i.e., worker name. 
Have the ability to deploy each board game on its own ("npm run deploy" in the game's folder) and all board games together

Use this as a reference: https://github.com/doublependu/chess
- ~/Repos/mine/public/chess
- sky island
    - perhaps make better trees on the sky island using: github.com/casmo/tree.js
- pieces
- destruction animation when it applies
- reverse time
- etc

Each game should also have the following play modes
1. against a bot
2. against a local friend
    - for example, take turns in playing the game by passing an ipad around
3. against online friends through p3p2

Each game should have a few tutorial modes
- basic moves
- beginner strategies
- intermediate strategies
- advanced strategies



# General

- Loading page and pause screen should have 
    - a "fork me on github" link to encourage adaptation
    - a link to "more games on [Maize.Live](https://maize.live)"
- For now, the project should be deployed as a static website
- Prepare the project to deploy on cloudflare using wrangler with preview url = false
- Show the game's version in an unused corner of the game. 
    - template: "v.<first 4 letters of the deployed git commit>"
- If the project allows, use responsive design and make sure to use the full screen on both PC and mobile with different screen sizes and aspect ratio 
    - mobile: mid-game, transition between horizontal and vertical screen should work without incorrect scaling
    - mobile: if possible, should prevent touch-based zooms that the user can't zoom back out
- Should write scripts to play the game as a human player
    - make sure the game is balanced and fun for a human player
    - record the gameplay for reference but don't commit the recordings
    - use this to improve the gameplay and reduce bugs
- Add a link to download the entire game as a single html file to play offline



# Choice of technology

- If 3D rendering is needed, use [three.js](https://threejs.org/), unless stated otherwise
- If multiplayer is needed, use [p3p2](https://p3p2.me), unless stated otherwise
- If a Physics engine is needed, decide on what's best


