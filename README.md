# Hollowmere

A 3D medieval action game for the browser, made for a phone held sideways. Play alone, or with up to three friends.

**Play:** https://pangonislog13-maker.github.io/hollowmere-game/

To play together, tap Together, make your server, then Invite with a link. Nobody needs an account. Whoever makes the server has to keep the game open.

Phones find each other through free public message servers (Eclipse, EMQX and HiveMQ). Your player name, friend code and server pass through them, and anyone can read those, so do not use your real name. Players' browsers then connect straight to each other where they can, so the others you play with could learn your internet address. Where they cannot, as often on mobile data, the fight goes through the message servers too.

These are the finished game files only. Uses [three.js](https://threejs.org) and [PeerJS](https://peerjs.com), both under the MIT License.

`node check.js` checks that players find each other when no direct connection is possible.
