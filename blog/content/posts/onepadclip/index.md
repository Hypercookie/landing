---
title: "Building a one-time pad messenger for the iPhone"
slug: onepadclip
date: 2026-12-18
summary: "An iPhone messenger built on the one-time pad. The cipher was easy. The key exchange and the camera randomness took far longer to get right."
tags: [security, cryptography, ios, lean]
toc: true
---

In 2022, two researchers broke SIKE, an encryption scheme that was still in the
running to become a post-quantum standard. Their attack [took about an hour on one processor](https://www.cryptomathic.com/blog/nist-post-quantum-cryptography-standardization-sike-bites-the-dust).
In July 2026 the signature scheme HAWK
[was withdrawn](https://hawk-sign.info/) from NIST's separate search for new
signature schemes after a new attack. RSA still stands, but the estimated size of the quantum
computer that could break a 2048-bit key fell from 20 million noisy qubits in
2019 to [less than a million](https://arxiv.org/abs/2505.15917) in 2025.

SIKE and HAWK were candidates, and the schemes that did become standards are
holding up. Still, almost all encryption we use depends on nobody finding a
better attack. The one-time pad
doesn't, and I wanted to see if I could build a usable messenger around it.

Two people who meet could also just swap a 256-bit key and use AES. But AES is
secure only as long as nobody finds a way to break it. I wanted what Shannon
called perfect secrecy, where the ciphertext gives an attacker nothing to work
with, however much computing power they have.

The result is OnePadClip, an iPhone app. Two people meet and their phones
generate a shared pad of random bytes, between 16 MB and 1 GB. Every message
uses up some of it. When the pad is empty, they meet again.

{{< figure src="intro.png" alt="Five intro screens of the app: Messages that stay secret, Meet once in person, Every byte is used once, Send it any way you like, Know the limits" caption="The app's intro, from the iOS simulator" >}}

It is a research prototype and nobody has audited it, so please don't trust it
with anything important.

## The cipher is one line

To encrypt a message $m$, XOR it with pad bytes $k$ of the same length. To
decrypt, do it again:

$$
c = m \oplus k, \qquad c \oplus k = m
$$

If the pad is random, an attacker who sees $c$ learns at most how long the
message is. For every possible message of that length there is exactly one pad that
would have produced $c$, and all pads are equally likely. More computing power
doesn't help, because the ciphertext doesn't contain the answer.

{{< figure src="two-keys.svg" alt="One ciphertext decrypts to ATTACK AT DAWN under one key and to RETREAT AT TEN under another" caption="The same 14 bytes are ATTACK AT DAWN under one pad and RETREAT AT TEN under another." >}}

Shannon proved this in 1949, along with the price: the pad must be as long as
everything you will ever send, and no byte may be used twice. If you do reuse
one, XORing the two ciphertexts cancels the pad and leaves the two messages on
top of each other.

{{< figure src="reuse.svg" alt="Two black-and-white pictures, HI BOB and a ring, each XORed with the same random noise, look like noise; XORing the two ciphertexts shows both pictures overlaid" caption="Two pictures encrypted with the same pad. Each looks like noise until you XOR them." >}}

So the app splits the pad in half, and each phone only writes from its own half.
It saves its new position to disk before it encrypts. A crash can waste a few
bytes, but the same bytes never go out twice. Used parts of the pad are deleted.

The XOR doesn't stop anyone from changing a message on the way, so each one also
carries a Poly1305 tag, a checksum that only someone with the pad can compute.
It uses 32 fresh pad bytes. Messages are also filled up to at least 256 bytes to
hide how long they are, so a short text costs 288 bytes of pad. 1 GB is enough
for about 3.7 million of them, half for each person.

This part was easier to implement than I had expected.

## The key exchange

Both phones have to end up with the same pad, and nobody else may have it. Designing
this step and testing it took a lot of time. Every test is tedious, because it
needs two phones that go through the whole exchange.

Each phone generates its own random bytes, and the pad is the XOR of the two.
One good random generator is then enough, as long as neither phone can choose its
bytes after seeing the other's. That is why both first send a hash of their
contribution, and reveal the contribution itself only after the other hash has
arrived.

{{< figure src="commit-reveal.svg" alt="Sequence diagram: Alice and Bob exchange the hashes H(a) and H(b), then a and b, check the hashes, and set pad = a XOR b" caption="Both phones commit to their bytes before either reveals them." >}}

To be sure they are talking to each other, the phones scan a code from each
other's screen. It holds a hash of a fresh public key, and the pad data then
travels over local Wi-Fi, encrypted with that key. At the end both screens show
six words, which the two people compare. If someone had placed themselves
between the phones and run a separate exchange with each, the words would differ.

{{< figure src="pairing.png" alt="Three iPhone screens: a round pairing code, a progress ring while the pad is built, and six words to compare" caption="Scan each other's code, build the pad, compare six words" >}}

On paper that is a short protocol. In the app it broke in places the protocol
says nothing about:

- The joining phone connected as soon as it had scanned the first code and
  jumped to the transfer screen. Its own code never appeared, so the other phone
  had nothing to scan.
- Taking a screenshot triggered a warning, and the warning closed the pairing
  screen and cancelled the exchange.
- Leaving the app for a moment locked it and threw the exchange away.

The six words had a quieter problem. They were computed from the handshake and
the finished pad. But anything on a screen that depends on the pad tells an
onlooker something about the pad, even if it is only 48 bits. In the latest
revision, the words depend on the handshake alone.

The Wi-Fi transfer is also the weak spot of the whole design. It is protected by
X-Wing, which combines ML-KEM with X25519, and that is exactly the kind of
encryption I wanted to get away from. Someone who records the meeting and breaks
X-Wing years later gets the pad. The attacker has to be within radio range on
the day you meet, which is much harder than recording internet traffic, but the
app can't rule it out.

For the next revision I'm considering moving the pad data on a USB stick instead.
Then there would be no radio transfer to record, and the exchange wouldn't need
X-Wing.

## Random numbers from a camera

A pad is only as good as its random bytes. By default they come from iOS, whose
generator stretches a small random seed into as much output as you ask for. I
have no reason to think it's weak. But a gigabyte grown from a few hundred bits
is not a true one-time pad, because its security again depends on an algorithm.

Light is a better source. The number of photons that hit a pixel during an
exposure varies at random, and quantum mechanics says nobody can predict it. If
you put white paper over the iPhone's camera and turn on the torch, every pixel
measures that noise.

{{< figure src="shot-noise.svg" alt="Animated grid of evenly lit pixels flickering at random, next to the Poisson distribution of photon counts with mean 100" caption="The light stays the same, but the photon count changes with every frame." >}}

I didn't invent this. A group in Geneva
[got quantum random numbers out of a phone camera](https://arxiv.org/abs/1405.0435)
in 2014, and in 2015 an app called Zendo
[exchanged one-time pads in person](https://techcrunch.com/2015/03/24/one-time-pads-ride-again/).
Given how old both ideas are, I was surprised by how little testing I could
find, especially on current phones.

### The camera didn't behave

This was just as tedious to test as the key exchange, because it only works on a
real phone. My first attempts on an iPhone 18 Pro mostly failed. The app complained that a
nearly white image was too dark: it had thrown out every pixel as overexposed,
found nothing left to measure, and responded by raising the exposure even
further. The raw image also came with 192 columns of zeros at the edge that had
to be cropped.

The app takes 8 bits from each pixel, estimates how many of them an attacker
couldn't predict, and never counts on more than 4. It then hashes many pixels
down to fewer, nearly uniform bytes. Standard health tests watch the raw data,
and on the iPhone one of them failed: in one part of the image a single value
came up about 15% of the time. I limited the estimate for cases like that, and
the tests passed.

The bigger problem showed up later, when I recorded raw data and ran it through
the tools NIST publishes for estimating randomness. For the green pixels, every
estimate was well above what the app counted on. Among the red and blue ones,
neighbours of the same colour had the same value 3 to 19 times more often than
independent noise would. For one of the two colours, in the centre of the image,
the app counted on 3.96 bits per pixel while NIST's lowest estimate was 2.95.

{{< figure src="entropy.svg" alt="Dot chart per raw stream: credited min-entropy before and after the cap against NIST's lowest estimate; the worst red/blue stream was credited 3.96 bits against an estimate of 2.95, now 2.50" caption="Bits per pixel the app counts on, against NIST's lowest estimate (iPhone 18 Pro, 24 frames). The new limits were computed on the same recording." >}}

The health tests had missed this because they look for a sensor that is stuck or
nearly stuck. A sensor that copies every tenth value passes. The app now lowers
its estimate when pixels repeat their neighbours. The latest revision
does this more strictly and adds a health test that counts repeats.

I still don't know why red and blue behave like this. The values cluster in a
regular pattern, which could mean that the raw data gets rescaled somewhere
before my app sees it, but I haven't been able to confirm that.

The camera's bytes are XORed with the ones from iOS, so even a bad camera can't
make the pad worse than it was without it.

## What is proven and what isn't

I had the central claims checked in [Lean 4](https://lean-lang.org/), a proof
assistant that accepts a proof only if every step follows. That covers the
secrecy of the messages, a limit on forgeries for the type of tag I use, and the
step that turns noisy camera data into nearly uniform bytes. The proofs rest on
assumptions about the camera and the meeting, which I had to write down.

Lean checks the maths. It doesn't check my Swift code. For that there are
unit tests, and for Poly1305 also published test vectors. Lean also can't tell whether a camera sensor does
what I assume. The red and blue pixels broke one of my assumptions, and no proof
would have caught that.

What's still open:

- Someone other than me needs to audit it.
- The camera has been measured on one phone, at one brightness. The new limits
  need a fresh recording that wasn't used to design them.
- The pad exchange still relies on X-Wing if someone records the Wi-Fi.
