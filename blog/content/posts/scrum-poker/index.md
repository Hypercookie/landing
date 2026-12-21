---
title: "Scrum poker rooms that sleep between votes"
slug: scrum-poker
date: 2026-11-02
summary: "A scrum poker app without accounts, where the link is the key to the room. It runs on Cloudflare Workers with one Durable Object per room, and the rooms sleep whenever nobody is clicking."
tags: [cloudflare, websockets, javascript, security]
toc: true
---

In scrum poker, a team estimates how much work a ticket is. Everyone picks a card
face down, and all cards are turned over at once, so nobody is swayed by whoever
speaks first. Then the lowest and the highest card explain themselves.

I built an app for that, and you can use it at
[poker.faustinus.eu](https://poker.faustinus.eu). You create a room, share the
link, and everyone who opens it types a name and is at the table. There is no
login.

{{< figure src="voting.webp" alt="The app during a vote: four face-down cards, one empty outline for Emil, a Reveal cards button, a dinosaur game below and a list of three tickets on the right" caption="Four of five have voted. Whoever is done can play the dinosaur game until the reveal." >}}

It started as an ordinary Node server. The public version now runs on Cloudflare,
without a server of mine, and most of this post is about what had to change for
that.

## What it does

You paste a list of tickets, one per line, and the team works through them. Links
are recognised, including the Markdown links you get when you copy from Jira. After
the reveal, the app shows the average, the median and the distribution, and marks
the people at both ends with "Please explain".

{{< figure src="revealed.webp" alt="The same round after the reveal: cards 5, 8, 3, 5 and 13, with the 3 and the 13 marked as outliers and the statistics below the table" caption="After the reveal. Card illustrations: [Redbooth](https://github.com/redbooth/scrum-poker-cards), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)" >}}

If one card is clearly the most common, the people who picked it don't have to
explain anything. With 5, 5, 5, 5 and 8, only the 8 gets marked. And if the rule
would mark everyone, it marks nobody, because then the whole team needs to talk
anyway.

Until the reveal, the server doesn't send other people's votes to your browser at
all. It only says who has voted, so looking at the network traffic doesn't help.
The one exception is the Magic Estimation deck, which is played openly on purpose.

## One room, one object

Everyone in a room has to see the same state. On a single Node server that is easy:
the room is an object in memory, and all WebSockets end up in the same process. A
Cloudflare Worker doesn't work like that. Two people in the same room may be handled
by two different instances that share no memory.

[Durable Objects](https://developers.cloudflare.com/durable-objects/) solve this.
A Durable Object is a small piece of a program that exists once for a given name and
has its own storage. All connections for one name arrive at the same object. A poker
room fits that very well, so each room is one Durable Object.

The rules of the game didn't have to be written twice. They live in one file that
knows nothing about the network and only expects a socket to have a `send` method
and a `readyState`. The Node server and the Worker both use it. What's different is
everything around it: accepting connections, saving, and waiting.

## Sleeping between votes

In a planning meeting people mostly talk. A room can sit there for ten minutes
with eight open connections and nothing to do. Cloudflare
[bills Durable Objects for the time they are active](https://developers.cloudflare.com/durable-objects/platform/pricing/),
and with the standard WebSocket API an open connection counts as active.

The [hibernation API](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)
changes that. Cloudflare keeps the connections open itself and removes the object
from memory after about ten seconds without work. The next message wakes it up again.
Meanwhile nobody in the room gets disconnected.

The catch is that everything in memory is gone after each nap. A little data can be
attached to each connection, and that survives:

```js
this.ctx.acceptWebSocket(server, [tag]);
server.serializeAttachment({ hash, conn: crypto.randomUUID() });
```

After joining, the attachment also holds the room ID and the ID of the person. When
the object wakes up, it loads the room from storage, goes through the open
connections and puts each one back on its seat.

Timers are the other problem, because a pending `setTimeout` keeps the object
awake. The app needs to wait in two places. Someone who loses their connection is
shown as offline after five seconds, and a room is deleted 14 days after it was last
used. Both now use an alarm, which Cloudflare stores and which wakes the object when
it's due. Each object has only one alarm, so the two share it. It is only ever moved
earlier, and when it goes off, the object checks what is actually due and sets it
again.

A few very short timers are left. The longest waits one second and collects anonymous
counters before they are sent off.

## The link is the key

Without accounts, the link decides who gets in. A room ID is a random UUID with 122
random bits, so guessing one is hopeless. The risk is that it leaks.

In the first version the ID was part of the path, `/r/<id>`. That is the obvious
way to do it, and it puts the key into every log that records request lines.
Reverse proxies do that, and so do Cloudflare's own analytics.

Now the ID comes after a `#`. Browsers never send that part of an address to the
server. But the Worker still has to know which object a connection belongs to, so
the browser sends a SHA-256 hash of the ID, and the object is named after that
hash. The ID itself follows in the first message on the open connection, and the
object checks that it matches the hash.

{{< figure src="room-id.svg" alt="The browser sends only a hash of the room ID in the request line. The room ID itself goes to the Durable Object in the first WebSocket message, and the object stores ciphertext" caption="The request line gets logged, so it only contains the hash." >}}

Old links still work. They redirect to the new form, and that first request is the
only one that still contains the ID.

The ID is also what the stored data is encrypted with. The key for AES-256-GCM is
derived from the room ID and a secret that only the Worker has. The ID is never
written to storage, so a copy of the storage alone is not readable.

This is not end-to-end encryption. While people are connected, the ID is attached to
their connections and the object can read the votes, and all of that is on
Cloudflare's machines. You have to trust Cloudflare and me with that.

## Deploying it

There is one Worker for everything. It serves the static files, answers the few
routes the app has and passes WebSockets on to the rooms. The central part of the
configuration is short:

```json
{
  "name": "poker",
  "main": "src/index.js",
  "assets": {
    "directory": "../public",
    "binding": "ASSETS",
    "run_worker_first": true
  },
  "durable_objects": {
    "bindings": [
      { "name": "ROOMS", "class_name": "Room" },
      { "name": "STATS", "class_name": "Stats" }
    ]
  },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["Room", "Stats"] }]
}
```

`run_worker_first` sends requests for static files through the Worker too. I need
that because the Worker sets the security headers and fills in the HTML pages.
`Stats` is a single object for the whole app that counts rounds and story points,
without names or room IDs.

By hand, a deployment is two commands:

```bash
npx wrangler secret put DATA_SECRET   # once, and never change it
npx wrangler deploy
```

If you change the secret later, no existing room can be decrypted any more.

Normally I don't run the second one. Cloudflare is connected to the repository and
deploys whenever something lands on `main`. Every other branch gets a
[preview](https://developers.cloudflare.com/workers/previews/) with its own URL and
its own empty Durable Objects, so a broken branch can't touch real rooms. Rooms in a
preview are deleted after a day without use. GitHub Actions also runs the tests in
Cloudflare's actual runtime, including one that puts a room to sleep and checks that
the connections and votes are still there when it wakes up.

### Keeping the data in the EU

Durable Objects can be tied to a region:

```js
const rooms = env.ROOMS.jurisdiction('eu');
const room = rooms.get(rooms.idFromName(hash));
```

The rooms are then stored and run in the EU only. That doesn't cover the whole path:
the Worker in front of them can run anywhere, and Cloudflare
[says](https://developers.cloudflare.com/durable-objects/reference/data-location/)
that object IDs are logged outside the region. Those are derived from the hash, so
they don't open a room.

You have to decide this at the start. The same name in another region is a
different object, so switching later would leave every existing room behind.

### The script I didn't write

The app has a strict Content Security Policy that only allows its own script files.
Then errors showed up in the browser console about a blocked inline script, although
my pages don't contain any.

It came from Cloudflare. Its bot detection adds a small script to every HTML page,
and my policy blocked it. Allowing all inline scripts would have fixed that and
thrown away most of the protection. Cloudflare has a
[better way](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/javascript-detections/):
if the policy contains a nonce, a random value that marks a script as allowed, it
reads the nonce from the header and puts it on its own script. So each HTML response
now gets a fresh one.

## What it costs

A sleeping room costs only its storage, which is a few kilobytes. Outgoing WebSocket
messages are free, and
[20 incoming ones count as one request](https://developers.cloudflare.com/durable-objects/platform/pricing/).

By my count, the limit you would hit first on Cloudflare's free plan is a different
one. Each change saves the room, and that writes two rows, one with the encrypted room
and one with the time of the last activity. The plan allows 100,000 written rows per
day, so it ends somewhere below 50,000 votes and other changes.

The messages themselves barely count towards the 100,000 daily requests. But an active
room also reports to the `Stats` object, up to once per second, and each report is a
full request. So the requests would run out not long after the rows.

## What's left

- I have only load-tested the Node version. One process handled 5,000 active
  people with 95% of votes confirmed within 17 ms, on a machine that was also
  running the test. I have no such numbers for the Worker.
- The limit on connections per IP address counts per room on Cloudflare. On the
  Node server it covers all rooms together.
- Every change sends the whole room to everyone in it. With 100 people that is about
  16 KB per person each time. For a normal team it doesn't matter, but sending only
  the changes would be better.
