---
title: "Building a photo mosaic that knows how far away you stand"
slug: photo-mosaic
date: 2026-12-21
summary: "A tool that turns thousands of photos of one person into a portrait of them. It arranges the photos for an eye two metres away, and works out how much better any arrangement could be."
tags: [python, optimization, computer-vision]
toc: true
---

A photo mosaic is a big picture made of small ones. From across the room you see
a portrait, and up close you see that every patch of colour is a photo. I wanted
one where all the small photos show the same person as the big one, printed as
an A2 poster.

That needs a tool that finds one person's face in thousands of photos, decides
which photo goes where, and gets the result onto paper. It all runs on my own
computer, and no photo gets uploaded anywhere.

Photos like that are private, so the pictures here come from a demo. I built it
from paintings that the National Gallery of Art in Washington has
[made free to use](https://www.nga.gov/artworks/free-images-and-open-access):
1,657 painted faces, arranged into Van Gogh's
[self-portrait from 1889](https://www.nga.gov/artworks/106382-self-portrait).

{{< figure src="poster.webp" alt="Left: a mosaic of Van Gogh's self-portrait. Right: an enlarged part of it, showing rows of painted faces from many centuries" caption="The demo poster, 45 × 63 tiles, and a close-up of the area around one eye" >}}

## Finding one face in thousands of photos

You give the tool five to ten photos of the person alone. A small detector finds
every face in every photo and video, and a second network turns each face into a
list of numbers, a fingerprint. Faces whose fingerprint is close to the examples
are rotated until the eyes are level, cropped to a square, and become tiles.

I tested this on 2,000 press photos from the public
[LFW dataset](https://www.kaggle.com/datasets/jessicali9530/lfw-dataset). One
person was in 520 of them, and the tool found all 520. It also reported two false
matches, but both times the person was standing in the background of someone
else's photo.

Strangers are easy to tell apart. Relatives are harder. In a test with siblings,
the first network I used let 7 of 31 photos of the wrong sibling through.
Switching to [ArcFace](https://arxiv.org/abs/1801.07698) brought that down to 0,
and all 96 photos of the right one were still found. The catch is that the
pretrained ArcFace model I use is licensed for non-commercial research only, so
the older network is still there as an option.

You can also add photos of people who are *not* the person but look similar, a
twin for example. A face then has to look more like the person than like any of
them, and close calls go to a folder for you to sort by hand.

## Which photo goes where

The simple way to build a mosaic is to compare average colours. Cut the portrait
into cells, and give each cell the photo whose colour fits best. Since a photo may
only be used a limited number of times, twice in the demo, the cells compete for
the good ones. That makes it an assignment problem, and those can be solved
exactly.

But the exact solution answers a slightly wrong question. It treats every cell on
its own, and nobody looks at a poster that way. From two metres a tile of 9.3 mm
covers about a quarter of a degree of your view. Your eye blurs neighbouring tiles
together, so a photo that is a bit too dark next to one that is a bit too light
looks right. Newspaper photos have always worked like this, with nothing but black
dots on white paper.

So the tool needs to know how the eye blurs. There is a model for that,
[S-CIELAB](https://doi.org/10.1889/1.1985127), published by Zhang and Wandell in
1997. It blurs colour much more than light and dark, and the size of the blur is
given in degrees, so it grows on the poster as you step back.

{{< figure src="distance.webp" alt="The same mosaic blurred for three viewing distances: at 1 metre the tiles are visible, at 2 metres they fade, at 5 metres only the portrait is left" caption="The demo poster as the model sees it from 1, 2 and 5 metres" >}}

Now the question is the right one: blur the mosaic, blur the portrait, and make
the difference $E$ between them as small as possible.

$$
E = \lVert g * (\text{mosaic} - \text{portrait}) \rVert^2
$$

Here $g$ is the eye's blur. Cells with eyes, mouth and strong edges count up to
three times as much. The price for the better question is that the cells now
depend on each other, and I know of no way to solve that exactly for 2,835 cells.
The tool starts from the cell-by-cell solution and keeps swapping photos as
long as a swap makes the blurred picture better.

## How good is good enough?

A search like that gets stuck. At some point no single swap helps, although a
better arrangement may exist a few bad swaps away. Simulated annealing deals with
this by accepting some swaps that make things worse, often at the start and then
less and less.

It needs a lot of attempts. Recomputing the blurred poster for each one would be
far too slow, but a swap only changes the picture near two cells, and its effect
can be calculated exactly from there. Compiled with
[Numba](https://numba.pydata.org/), that comes to about 100,000 attempts per
second on each processor core. Several runs go in parallel and the best one wins.

On the demo, eight runs of one minute each landed within 0.1% of each other, and
about 1% below the quick search. That could mean they are all close to the best
possible arrangement. It could also mean they all get stuck at the same level.

To find out, the tool can calculate a bound: a value of $E$ that no arrangement
can beat. The trick is to relax the rules and let a cell hold a blend of several
photos. That problem is convex, so it has no dead ends to get stuck in, and since
every real arrangement is also allowed there, none can do better than its minimum.

{{< figure src="bound.svg" alt="Dot chart of the error relative to the quick search: cell by cell 102.7, quick search 100, eight annealing runs 99.0 to 99.1, lower bound 80.1" caption="Error on the demo, with the quick search set to 100. No arrangement can get into the grey area." >}}

For the demo, the bound says that no arrangement can lower the error by more than
19%. On a set of 2,000 photographed faces it was 10 to 14%. The real gap is
smaller, because the bound is allowed to blend photos and a poster isn't, but I
can't say by how much.

## What you actually see

All of this improves a number. Here is the demo from two metres, arranged by plain
colour matching and by the full search:

{{< figure src="matchers.webp" alt="Two mosaics of the portrait as seen from 2 metres. The right one has a slightly clearer eye, ear and beard" caption="Colour matching (left) and eye model with annealing (right), both seen from 2 metres, photos unchanged" >}}

The eye, the ear and the edge of the beard are a bit clearer on the right. You have
to look for it, though. The remaining error comes mostly from the photos
themselves. Old portraits are brown, and no arrangement of brown paintings makes a
blue background.

What helps much more is cheating a little. The tool can shift each photo's colours
towards what its cell needs, and lay the portrait over everything very faintly, at
12% by default. It also does the reverse and moves the portrait's colours towards
what the photos can offer, so that less tinting is needed.

{{< figure src="tint.webp" alt="Three versions of the portrait: the mosaic with unchanged photos, brownish; the mosaic with tinting, closer to the painting; and the original painting with its blue background" caption="Photos unchanged, with the default tint and overlay, and the original painting" >}}

The search still matters if you want the photos left exactly as they are. If you
don't mind the tint, it does more for the picture than a minute of annealing.

## From the screen to paper

The poster can be printed in one piece. I also wanted to be able to glue it together
from real photo prints, so the tool lays the tiles out on sheets in the size a
drugstore prints. Each tile has its row and column underneath. A second file is the
poster paper with an empty grid and the same numbers.

{{< figure src="print.webp" alt="Left: part of a photo sheet with rows of faces, each labelled with row and column such as 18-17. Right: part of the empty grid with numbers in every square" caption="Part of a sheet to cut up, and part of the grid to glue the tiles onto" >}}

For the demo that is 15 sheets. The tool also estimates the work: about 5,820 cuts,
or six to ten hours with a paper cutter. I haven't put that estimate to the test
with the demo.

Some of the bugs were in the unglamorous parts around the search:

- Faces near the edge of a photo came out with stripes, because the missing part
  was filled by stretching the last row of pixels.
- You can leave an area free for text by adding a transparent PNG. One without
  transparency counted as solid, and the poster came out completely empty.
- Two photos with the same file name in different folders crashed the sorting.

## What's left

- The eye model is from 1997 and describes an average eye. I use its filters
  without the widest one, which only affects large areas.
- A lower error only means the model is happier. It doesn't show that people
  standing in front of the poster prefer that arrangement.
- The bound could be tighter. Right now it can't tell me whether the last few
  percent are there to be found.
