---
title: "OnePadClip: a one-time pad messenger for the iPhone"
slug: onepadclip
date: 2026-12-18
summary: "Meet once, build a shared random pad of up to 1 GB, then write until it is used up. The maths of the one cipher that cannot be broken, and everything it takes to use it safely on a phone: one-time MACs, Lean 4 proofs and pads made from photon noise."
tags: [security, cryptography, ios, lean]
toc: true
---

Almost every messenger rests on a bet: that nobody can break the mathematics
behind its encryption, not today and not in twenty years, when the recorded
traffic may still be lying around. OnePadClip is an experiment in not taking
that bet. It is an iPhone app built on the one-time pad, the one cipher that is
provably unbreakable, together with everything it takes to use one safely.

The idea is simple. Two people meet in person. Their phones build a large shared
pad of random bytes together, between 16 MB and 1 GB. From then on every
message uses fresh bytes from that pad, and when the pad is used up they meet
again.

{{< figure src="intro.png" alt="Five intro screens of the app: Messages that stay secret, Meet once in person, Every byte is used once, Send it any way you like, Know the limits" caption="The app's intro, from the iOS simulator" >}}

**It is a research prototype.** Nobody has audited it, and it should not be
trusted with anything that matters yet. This post is about why it works, in
maths that needs nothing beyond school algebra and a little probability.

## XOR, the only operation you need

Computers store everything as bits, and the one-time pad needs a single
operation on them: XOR, written $\oplus$. It compares two bits and gives 1 if
they differ, 0 if they are the same.

| $a$ | $b$ | $a \oplus b$ |
| --- | --- | ------------ |
| 0   | 0   | 0            |
| 0   | 1   | 1            |
| 1   | 0   | 1            |
| 1   | 1   | 0            |

XOR has two properties that make it perfect for encryption. Doing it twice with
the same bit undoes it, $(a \oplus b) \oplus b = a$, and XOR with a random bit
gives a random bit, whatever $a$ was. To encrypt a message $m$, XOR it bit by bit
with pad bits $k$ of the same length. To decrypt, XOR again:

$$
c = m \oplus k, \qquad c \oplus k = m \oplus k \oplus k = m
$$

{{< figure src="xor.svg" alt="The letter H as the eight bits 01001000, XORed with the eight pad bits 10110101, gives the ciphertext 11111101" caption="The letter H, encrypted bit by bit. Every bit of the result depends on one pad bit only." >}}

## Why nobody can break it

"Unbreakable" usually means "nobody has managed yet". For the one-time pad it
means something much stronger, and it fits in three lines.

Take any message $m$ of $n$ bits and a pad $k$ drawn uniformly at random, so
each of the $2^n$ possible pads has probability $2^{-n}$. For a fixed message,
the map $k \mapsto m \oplus k$ is a one-to-one pairing between pads and
ciphertexts: each ciphertext $c$ comes from exactly one pad, namely
$k = m \oplus c$. So

$$
\Pr[C = c \mid M = m] = \Pr[K = m \oplus c] = 2^{-n} \quad \text{for every } m \text{ and } c.
$$

The ciphertext has the same distribution whatever the message was. Bayes' rule
then says that seeing it changes nothing about what the attacker believes:

$$
\begin{aligned}
\Pr[M = m \mid C = c]
&= \frac{\Pr[C = c \mid M = m]\,\Pr[M = m]}{\Pr[C = c]} \\
&= \frac{2^{-n}\,\Pr[M = m]}{2^{-n}} = \Pr[M = m].
\end{aligned}
$$

This is Shannon's *perfect secrecy*, from 1949. It holds against an attacker
with unlimited computing power, a quantum computer, or a thousand years. There
is nothing to break, because every message of the right length is equally
consistent with the ciphertext:

{{< figure src="two-keys.svg" alt="One ciphertext decrypts to ATTACK AT DAWN under one key and to RETREAT AT TEN under another" caption="The same 14 bytes are ATTACK AT DAWN under one pad and RETREAT AT TEN under another. Without the pad, both are equally likely." >}}

Shannon also proved the price. Perfect secrecy needs at least as many possible
keys as possible messages: if there were fewer, some message would not be
reachable from a given ciphertext with any key, and the attacker would learn
that it was not sent. So the pad has to be as long as everything it will ever
encrypt. That price is why nobody uses one-time pads. A phone with a lot of
storage makes it payable.

## The one rule: never reuse a byte

The guarantee above needs the pad to be random *and used once*. Encrypt two
messages with the same pad bytes and XOR the two ciphertexts: the pad cancels
out,

$$
c_1 \oplus c_2 = (m_1 \oplus k) \oplus (m_2 \oplus k) = m_1 \oplus m_2,
$$

and what is left is the two messages laid over each other, with no key at all.
With pictures it is easy to see:

{{< figure src="reuse.svg" alt="Two black-and-white pictures, HI BOB and a ring, each XORed with the same random noise, look like noise; XORing the two ciphertexts shows both pictures overlaid" caption="Both pictures encrypted with the same pad. Each ciphertext alone is pure noise. XOR the two, and both pictures appear. This is roughly how the Venona project read Soviet messages whose pads had been reused." >}}

OnePadClip makes reuse structurally impossible rather than merely unlikely. The
pad is split into two halves, and each phone writes only in its own half, from
left to right. A phone saves its new position to disk *before* it encrypts, so a
crash at the worst moment wastes a few bytes but never sends two messages with
the same ones. The two phones never need to agree on anything to stay out of
each other's way.

{{< figure src="pad-layout.svg" alt="The pad as a bar: a small setup area, Alice's half and Bob's half, each consumed from left to right" caption="One writer per half. Used bytes are deleted for good." >}}

Used bytes are not just marked as used. The pad is stored in encrypted chunks of
256 KiB, and when a chunk is used up its key is destroyed, so the bytes become
unrecoverable even from the flash memory. Someone who seizes a phone later and
has recorded the traffic still cannot decrypt the old messages. Pad data is also
kept out of backups and bound to the phone's Secure Enclave.

## Integrity: secrecy is not enough

The one-time pad hides the message, but it does not protect it. Flipping a bit
of the ciphertext flips the same bit of the message, and the receiver cannot
tell. If an attacker knows that a message says `PAY 100`, they can XOR in
`PAY 100` $\oplus$ `PAY 900` and the receiver reads `PAY 900`.

So every message also carries a tag, computed with Poly1305 under 32 fresh pad
bytes. Those bytes are two numbers, $r$ and $s$. The message is cut into
16-byte blocks $m_1, \dots, m_q$, read as numbers, and the tag is a polynomial
in $r$, plus $s$:

$$
\begin{aligned}
h_r(m) &= \big( m_1 r^{q} + m_2 r^{q-1} + \dots + m_q r \big) \bmod p, \qquad p = 2^{130} - 5, \\
t &= \big( h_r(m) + s \big) \bmod 2^{128}.
\end{aligned}
$$

Why can't an attacker who sees $(m, t)$ make a valid tag $t'$ for a different
message $m'$? They would need $h_r(m') - h_r(m) = t' - t$. The left side is a non-zero polynomial in the unknown $r$ of
degree at most $q$, and a polynomial of degree $q$ has at most $q$ roots. The
secret $r$ is one of about $2^{106}$ equally likely values (some of its bits are
fixed), and $s$ acts as a one-time pad on the polynomial's value, so the tag
reveals nothing about $r$. A guess therefore succeeds with probability at most
about $q / 2^{106}$. Bernstein's precise bound for a message of $L$ bytes is

$$
\Pr[\text{forgery}] \le \frac{8 \lceil L/16 \rceil}{2^{106}},
$$

about $2^{-91}$ for a 64 KiB message. Like the secrecy, this holds against
unlimited computing power, because it is counting, not hardness. This is the
Wegman-Carter construction, and it is why the MAC key must be fresh pad bytes
every time: two tags under the same $r$ would give away $r$.

Voice calls use the same idea with a smaller, faster polynomial over the prime
$2^{61}-1$, one hash key per 30-second block and a fresh 8-byte mask per packet.

## What a message costs

Every message is padded up to a size class before encryption, so an observer
learns only the class, not the length: 256 B, 1 KiB, 4 KiB, 16 KiB, then
multiples of 64 KiB. A short text costs one 256-byte class plus the 32 MAC
bytes, 288 bytes of pad in total. A 1 GiB pad holds about

$$
\frac{2^{30}}{288} \approx 3.7 \text{ million}
$$

short messages, split between the two people. Text is compressed first when that
drops it into a smaller class. A call needs $50$ packets per second of $40 + 8$
pad bytes each, $2\,400$ bytes per second per person, about 8.6 MB an hour.

{{< figure src="lifetime.svg" alt="Bar chart on a log scale: how long one person's half of a 1 GiB pad lasts at different daily use" caption="How long one person's half of a 1 GiB pad lasts per day of use. Photos assumed at 500 KB, sent fully on the pad. Text barely uses the pad; media and calls do." >}}

Text is no problem at all. Photos and calls are, which is why the app has a
second mode for big media, labelled *Strong* instead of *Perfect*: the file is
encrypted with AES-256 and only its key travels on the pad. That is as strong as
AES, not unconditionally secure, and the app says so.

{{< figure src="overview.png" alt="Three iPhone screens: the list of pads with how much is left, a chat, and the first page of the intro" caption="The list of pads shows how much of each is left" >}}

## Making the pad together

A one-time pad is only as good as its randomness. If the pad came from one
phone, that phone's random generator would have to be trusted completely. So
both phones contribute: Alice draws random bytes $a$, Bob draws $b$, and the pad
is $a \oplus b$.

This is uniform as soon as *one* of the two is, as long as they are independent:
for any fixed $b$, the map $a \mapsto a \oplus b$ is again a one-to-one pairing,
so a uniform $a$ gives a uniform $a \oplus b$. The catch is "independent". If Bob
could see $a$ before choosing $b$, he could pick $b = a \oplus x$ and force the
pad to be any $x$ he likes. So each phone first commits to its contribution by
sending a hash of it, and only reveals the contribution once it has received the
other's commitment:

{{< figure src="commit-reveal.svg" alt="Sequence diagram: Alice and Bob exchange the hashes H(a) and H(b), then a and b, check the hashes, and set pad = a XOR b" caption="Commit, then reveal. Neither side can choose its bytes after seeing the other's." >}}

The phones meet in person. Each shows a round pairing code, a ring of dots
designed for the app, and scans the other's. The code holds a hash of a fresh
post-quantum public key (X-Wing: ML-KEM-768 combined with X25519). The phones
connect over local Wi-Fi, set up an encrypted channel bound to the codes they
scanned, and exchange their contributions. At the end both screens show six
words from a list of 256, a 48-bit fingerprint of the whole exchange, and the
two people read them aloud.

{{< figure src="pairing.png" alt="Three iPhone screens: a round pairing code, a progress ring while the pad is built, and six words to compare" caption="Show and scan the ring code, build the pad, compare six words" >}}

This Wi-Fi link is the one place where the pad relies on computational
cryptography. Someone who records the radio traffic of the meeting and later
breaks X-Wing could recover the pad. "The meeting is not recorded" is therefore
an explicit assumption, not something the app can prove.

## Sending

Once there is a pad, messages can travel any way at all, since the ciphertext
reveals nothing. The first version only copied them to the clipboard as text,
to paste into any other messenger, which is where the name comes from. Today
the app talks directly to the other phone when both are nearby or online
(Bonjour on the local network, WebRTC over the internet). When that is not
possible, it falls back to a small relay on a free Cloudflare Worker. The relay only ever sees ciphertext in
fixed size classes.

Push notifications were the tricky part. If each chat registered its own push
token, the relay would learn which mailboxes belong to the same phone, and so
who talks to whom. Instead each phone registers once, and the relay wakes
*every* registered phone with a silent push every 15 minutes. The phone checks
its own mailboxes and shows the notification itself.

{{< figure src="dark.png" alt="The pads list, a chat and the ring code in dark mode" caption="Dark mode" >}}

## Refreshing a pad without meeting

When a pad runs out, the clean answer is to meet again. The tempting shortcut
is a mutual friend: Carol has pads with both Alice and Bob, so Alice could send a
new key to Carol, and Carol passes it on to Bob. But then Carol knows the key.
This is not a weakness of one protocol but a theorem: if every path from Alice
to Bob runs through Carol, then everything Bob receives, Carol could have
computed, so Carol can read whatever Bob can.

With two friends who do not talk to each other, it works. Alice picks the new
key $k$ and a random share $k_1$, and sets $k_2 = k \oplus k_1$. One friend
carries $k_1$, the other $k_2$, each over their own pads. Each share on its own
is uniformly random, by the same XOR argument as before, so each friend learns
nothing. Bob computes $k_1 \oplus k_2 = k$.

{{< figure src="relays.svg" alt="Left: A sends k through C to B, so C sees k. Right: A sends share k1 through C1 and k2 through C2; each sees only noise and B computes k = k1 XOR k2" caption="One relay always learns the key. Two relays that don't collude learn nothing." >}}

A one-time MAC from a small reserve, set aside when the pad was made, catches a
friend who changes their share. And because routing keys through contacts
reveals who knows whom, the feature is off by default and each person has to
opt in.

## Proofs a computer checks

For a security project, "I am pretty sure it is correct" is not a good
standard. The central claims are proven in [Lean 4](https://lean-lang.org/) with
Mathlib, so the computer checks every step:

| Claim                                                                  | Status |
| ---------------------------------------------------------------------- | ------ |
| Perfect secrecy of the one-time pad, for any message distribution     | proven |
| Reusing pad bytes leaks the XOR of the messages                       | proven |
| Shannon's bound: at least as many keys as messages                    | proven |
| Polynomial MAC: forgery probability at most $\ell / \lvert F \rvert$  | proven |
| Call MAC over $\mathbb{Z}/(2^{61}-1)$, for seen and fresh packets     | proven |
| A single relay can always compute a refreshed key                     | proven |
| XOR and Shamir shares over several relays keep the key secret         | proven |
| Group chats: removed members learn nothing, dummy slots hide who knows whom | proven |

There is no `sorry`, Lean's placeholder for a missing step, anywhere in them.
The proofs cover the mathematics, not the Swift code: Poly1305 is proven at the
level of the polynomial over a field, not byte by byte, and the app is checked
against published test vectors instead.

## Pads from photon noise

One assumption kept bothering me. Both phones' random bytes come from the
operating system's generator, which is a deterministic algorithm seeded from
hardware noise. It is very good, but it is only *computationally* secure,
roughly like AES-256. Both phones run Apple's code, so a flaw in it would hit
both contributions at once, and the commit-reveal trick would not help. A pad
that is only as strong as AES gives up the point of the one-time pad.

So the app can make pads from physics. Cover the back camera with white paper
or a fingertip and turn on the torch, so every pixel sees the same flat light.
Light arrives as individual photons, and the number that hits a pixel during an
exposure follows a Poisson distribution: if a pixel catches $N$ photons on
average, the count fluctuates by $\sigma = \sqrt{N}$ from frame to frame. This
*shot noise* is a quantum effect. Nobody, including the attacker, can predict
it.

{{< figure src="shot-noise.svg" alt="Animated grid of evenly lit pixels flickering at random, next to the Poisson distribution of photon counts with mean 100" caption="Same light, different counts every frame. The spread is √N: the noise is a property of light itself." >}}

### How much randomness is in a pixel?

Not every bit of a pixel value is random: the high bits mostly say how bright
the light is. The right measure is *min-entropy*, which looks only at the
attacker's single best guess:

$$
H_\infty(X) = -\log_2 \max_x \Pr[X = x].
$$

A sample with $H_\infty = 4$ bits can be guessed with probability at most
$2^{-4} = 1/16$, no matter how clever the attacker is. Ordinary (Shannon)
entropy is an average and can be large even when one value is quite likely, so
it is the wrong tool for security. The app estimates the noise of every tile
and colour channel from the frames themselves, credits each sample with a
conservative min-entropy, and runs the NIST SP 800-90B health tests on the raw
samples.

### Squeezing out the noise

Raw samples with 4 bits of min-entropy in 8 bits are not uniform yet. A
*randomness extractor* condenses them. The app multiplies the raw bits by a
random Toeplitz matrix over $\mathrm{GF}(2)$, a matrix whose every diagonal is
constant, so that $n + m - 1$ seed bits describe all of it. The leftover hash
lemma says how much can be taken out: from $n$ input bits with a total
min-entropy of $k$, the output of

$$
m = k - 2s \text{ bits is within } 2^{-s} \text{ of uniform.}
$$

The app uses $s = 65$. The seed of the matrix also comes from the camera, so the
whole chain depends on physics and not on any algorithm being unbroken. The
result is XORed with the operating system's generator, so it can only add
strength, and then goes into the commit-reveal exchange as before.

### What the measurements found

On an iPhone 18 Pro an early self-test made 16 MB of pad in about three
seconds; a frame now yields about 4.5 MB after all the caps. Running
NIST's reference estimators on recorded raw samples found a real problem: the
red and blue channels repeated neighbouring values 3 to 19 times more often
than their histograms predicted, so the noise model credited them with more
entropy than they had. The credit is now also capped by how predictable each
stream actually is, in six directions and across frames.

{{< figure src="entropy.svg" alt="Dot chart per raw stream: credited min-entropy before and after the cap against NIST's lowest estimate; centre red was credited 3.96 bits before against an estimate of 2.95, now 2.50" caption="Credited min-entropy against NIST's lowest estimate (iPhone 18 Pro, 24 frames). Centre red was over-credited before the cap; now every stream sits below its estimate." >}}

### One theorem for the whole chain

All of this is written up as a draft paper with a single end-to-end theorem,
again checked in Lean: if each block of camera data has the credited
min-entropy given everything the attacker knows, the seed bits are nearly
unbiased, and the meeting is not recorded, then the attacker's entire view of a
message is within

$$
\varepsilon \le 2^{-38} \quad \text{for a 1 GiB pad}
$$

of perfect secrecy. In words: no test the attacker can run on everything they
see distinguishes the real system from a perfect one-time pad with probability
better than one in 270 billion. The three conditions are physical. They are
stated, argued and tested, not proven, and so far they are tested on one phone
at one light level.

## What is missing

{{< figure src="settings.png" alt="Settings, security and privacy pages of the app" caption="The app states its own guarantees and limits in Settings" >}}

- An audit by someone who did not build it.
- Camera measurements on more phones, in more light, on recordings that were not
  used to design the credit cap.
- Group chats exist in the core library and its proofs, not in the app yet.
- Swift cannot guarantee that every copy of a message in memory is wiped.

The honest summary: the cryptography is the easy and provable part. The work
is in everything around it, from crash-safe bookkeeping to push notifications
that do not reveal who talks to whom, and in being precise about the few places
where the guarantee still rests on an assumption.
