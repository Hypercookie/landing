# Changelog

## [2.5.0](https://github.com/Hypercookie/landing/compare/v2.4.0...v2.5.0) (2026-12-21)


### Features

* **blog:** add the Gitea plugin and scrum poker posts ([#230](https://github.com/Hypercookie/landing/issues/230)) ([80bbd84](https://github.com/Hypercookie/landing/commit/80bbd841eb0f2cd387ad00fb1809e3ceea59ea9b))
* **blog:** add the photo mosaic post ([#228](https://github.com/Hypercookie/landing/issues/228)) ([95e4c36](https://github.com/Hypercookie/landing/commit/95e4c364d0dff360842e8e1a581ff9fd37e5f7d6))

## [2.4.0](https://github.com/Hypercookie/landing/compare/v2.3.0...v2.4.0) (2026-12-21)


### Features

* **blog:** rewrite the OnePadClip post, remove "How this blog is built" ([#226](https://github.com/Hypercookie/landing/issues/226)) ([93dc4d8](https://github.com/Hypercookie/landing/commit/93dc4d841ca30d48733f6c074d812d6666295641))
* link the blog from the header ([#221](https://github.com/Hypercookie/landing/issues/221)) ([f4ee356](https://github.com/Hypercookie/landing/commit/f4ee35602f691a0307da4346fa9af245bcae0a45))

## [2.3.0](https://github.com/Hypercookie/landing/compare/v2.2.0...v2.3.0) (2026-12-18)


### Features

* **blog:** OnePadClip post; fix the blog build for Hugo 0.172 ([#222](https://github.com/Hypercookie/landing/issues/222)) ([68a77b1](https://github.com/Hypercookie/landing/commit/68a77b10c3223db69b8eb9ae6c824ec0d3904bbe))

## [2.2.0](https://github.com/Hypercookie/landing/compare/v2.1.0...v2.2.0) (2026-12-18)


### Features

* **blog:** add blog.faustinus.eu for project write-ups ([#215](https://github.com/Hypercookie/landing/issues/215)) ([6c47693](https://github.com/Hypercookie/landing/commit/6c47693c165769ef46ef04d8410efc3a6ffb7972))
* Faustinus Rack display font for headings ([#216](https://github.com/Hypercookie/landing/issues/216)) ([2e726db](https://github.com/Hypercookie/landing/commit/2e726dbd81cd10a8b33be61a073030ae14e05ca6))

## [2.1.0](https://github.com/Hypercookie/landing/compare/v2.0.2...v2.1.0) (2026-12-16)


### Features

* serve robots.txt and sitemap.xml ([#213](https://github.com/Hypercookie/landing/issues/213)) ([d636191](https://github.com/Hypercookie/landing/commit/d63619113f73f21447db6925672397fba80961b7))

## [2.0.2](https://github.com/Hypercookie/landing/compare/v2.0.1...v2.0.2) (2026-12-14)


### Bug Fixes

* **deps:** routine dependency maintenance ([#211](https://github.com/Hypercookie/landing/issues/211)) ([e0607c9](https://github.com/Hypercookie/landing/commit/e0607c996189453b9d853b2a317a4e37d9d41e27))

## [2.0.1](https://github.com/Hypercookie/landing/compare/v2.0.0...v2.0.1) (2026-12-10)


### Bug Fixes

* **proxy:** drop npm, corepack and yarn from the runtime image ([#207](https://github.com/Hypercookie/landing/issues/207)) ([4236539](https://github.com/Hypercookie/landing/commit/4236539d6823a86b986b095aabcd09c875194f5d))

## [2.0.0](https://github.com/Hypercookie/landing/compare/v1.12.0...v2.0.0) (2026-12-03)


### ⚠ BREAKING CHANGES

* the site image now serves a minified build (dist/, built by scripts/build.mjs in the Dockerfile, which fails above the 200 kB size budget) instead of src/ as is, and the page depends on a new service: the magic proxy (server/Dockerfile) routed at /api/magic. Without it the wish feature stays hidden.

### Features

* make a wish: visitors restyle the page, in a sandbox ([#202](https://github.com/Hypercookie/landing/issues/202)) ([a0f5cfd](https://github.com/Hypercookie/landing/commit/a0f5cfd61ddb28b8da1159ab1213dd70c2f421cc))

## [1.12.0](https://github.com/Hypercookie/landing/compare/v1.11.0...v1.12.0) (2026-11-29)


### Features

* add 512KB Club Orange Team badge to footer ([#200](https://github.com/Hypercookie/landing/issues/200)) ([c399284](https://github.com/Hypercookie/landing/commit/c399284279adbeafae141e68daee31e8c8696267))

## [1.11.0](https://github.com/Hypercookie/landing/compare/v1.10.0...v1.11.0) (2026-11-11)


### Features

* add the Java student tutor role to the timeline ([e11a230](https://github.com/Hypercookie/landing/commit/e11a230d822f6ac06a4477061bb2e9f3a0876513))
* filter the timeline by work or study ([be7234b](https://github.com/Hypercookie/landing/commit/be7234b3b0382a54edb8b05a2a5fe12c5bfb87db))
* give the tutor bar a dotted fill instead of a dashed outline ([c40727c](https://github.com/Hypercookie/landing/commit/c40727c9c324fada4874301781edd379dca0c46d))
* real timeline dates, tutor role and work/study filter ([80c6c7b](https://github.com/Hypercookie/landing/commit/80c6c7b0eafcb674f5614a30e5462c5c1855bf33))


### Bug Fixes

* B.Sc. Apr 2020 - Oct 2023, M.Sc. Oct 2023 - Apr 2026 ([df4d23f](https://github.com/Hypercookie/landing/commit/df4d23f36f0053a0d1a196b28b912c7320029961))
* B.Sc. ends and M.Sc. starts in Apr 2023 ([0be2fff](https://github.com/Hypercookie/landing/commit/0be2fff2bbd135d86fa8a260958557eaa84664fc))
* correct the tutor, B.Sc. and full-stack dates on the timeline ([486e6ce](https://github.com/Hypercookie/landing/commit/486e6ce71066408992a3fe9e61147fd6ff529a07))
* correct timeline dates and drop the logistics role ([a47c9e6](https://github.com/Hypercookie/landing/commit/a47c9e672377fe557f8715dbb44e7c46bbc1bc7b))

## [1.10.0](https://github.com/Hypercookie/landing/compare/v1.9.0...v1.10.0) (2026-11-11)


### Features

* keep the timeline's year scale in view on mobile ([729cccb](https://github.com/Hypercookie/landing/commit/729cccb2012308193246b8c9c92bff463280db6d))
* list the timeline newest first ([71c89b3](https://github.com/Hypercookie/landing/commit/71c89b36075860d09fc32c232c4e7942d7de8477))
* redraw the experience timeline as year spans ([f9281b1](https://github.com/Hypercookie/landing/commit/f9281b1166816f7185176699cc10005c1016295a))
* redraw the experience timeline as year spans ([61883c6](https://github.com/Hypercookie/landing/commit/61883c64d65900880224efadbff5084bc12e5a83))

## [1.9.0](https://github.com/Hypercookie/landing/compare/v1.8.0...v1.9.0) (2026-11-10)


### Features

* label rack units with the real node names ([c70e863](https://github.com/Hypercookie/landing/commit/c70e86384f47cf401f5d2b822a6bc2b0000c1122))
* label rack units with the real node names ([e286c4e](https://github.com/Hypercookie/landing/commit/e286c4e87db83233ec6f5662f63431b73d03e073))

## [1.8.0](https://github.com/Hypercookie/landing/compare/v1.7.0...v1.8.0) (2026-11-10)


### Features

* live cluster data in the rack and kubectl get nodes ([1b6de2c](https://github.com/Hypercookie/landing/commit/1b6de2cb3b3288fc7ad5478025dfa5963aadf576))
* live cluster data in the rack and kubectl get nodes ([1ba150f](https://github.com/Hypercookie/landing/commit/1ba150ffc772dadbcee1087d320aceeb08bab084))

## [1.7.0](https://github.com/Hypercookie/landing/compare/v1.6.0...v1.7.0) (2026-10-29)


### Features

* remove the poodle ([4a7fbb4](https://github.com/Hypercookie/landing/commit/4a7fbb4a3836e1df03c549ae8fffaf3c3df3f18e))
* remove the poodle ([74d82fe](https://github.com/Hypercookie/landing/commit/74d82fe01ed61091d6281be8369e84c1782780ef))

## [1.6.0](https://github.com/Hypercookie/landing/compare/v1.5.0...v1.6.0) (2026-10-29)


### Features

* make the poodle shy of the pointer instead of following it ([1f788e7](https://github.com/Hypercookie/landing/commit/1f788e7dfd9b96014fc66b88893540412f2245f3))
* shy poodle that avoids the pointer, terminal scrollbar fix ([ee37a4f](https://github.com/Hypercookie/landing/commit/ee37a4f71e87aeb1f033bdd8a4f22b3799a7eb61))

## [1.5.0](https://github.com/Hypercookie/landing/compare/v1.4.2...v1.5.0) (2026-10-29)


### Features

* add rack mode, Mephisto's poodle and a tiny terminal ([85a31e8](https://github.com/Hypercookie/landing/commit/85a31e846acf0c17f93cc9d8dcd5d4d701a05975))
* link bachelor and master theses ([d7ec588](https://github.com/Hypercookie/landing/commit/d7ec588ff8aaca60425fd48b85a26d8907ff30b9))
* poodle catches the pointer and turns into a devil linking to Faust ([0d291c4](https://github.com/Hypercookie/landing/commit/0d291c4a7ec30022b3572c24bfe840579790beb5))
* redesign landing page with Faustinus brand ([316a700](https://github.com/Hypercookie/landing/commit/316a7007d54713f3a5f70d143664f01f335a51b3))
* redesign landing page with Faustinus brand ([601fb19](https://github.com/Hypercookie/landing/commit/601fb1975c58619c94ff402475bda04f16d13093))


### Bug Fixes

* drop decorative 'online' badge from header ([f368c6f](https://github.com/Hypercookie/landing/commit/f368c6f3e5f5b29f9e877307db8a4d67d72725d5))

## [1.4.2](https://github.com/Hypercookie/landing/compare/v1.4.1...v1.4.2) (2026-10-27)


### Bug Fixes

* footer says hosted on a k3s cluster instead of NixOS ([fa4e19d](https://github.com/Hypercookie/landing/commit/fa4e19d33abd1d9b56966c6638ed56dc30c54595))
* footer says hosted on a k3s cluster instead of NixOS ([fee45eb](https://github.com/Hypercookie/landing/commit/fee45eb773f8498ec4941cd4697fdaa53406ae1e))

## [1.4.1](https://github.com/Hypercookie/landing/compare/v1.4.0...v1.4.1) (2026-10-24)


### Bug Fixes

* publish multi-arch image (amd64, arm64) ([64067c6](https://github.com/Hypercookie/landing/commit/64067c6786659d4ba3c50c44ca37812231e1afd6))
* publish multi-arch image (amd64, arm64) ([b00dd33](https://github.com/Hypercookie/landing/commit/b00dd33e3b691f712cc81d69a735a4cdf3493354))

## [1.4.0](https://github.com/Hypercookie/landing/compare/v1.3.3...v1.4.0) (2026-10-20)


### Features

* add Impressum and Datenschutzerklärung, self-host external assets ([#166](https://github.com/Hypercookie/landing/issues/166)) ([27152ab](https://github.com/Hypercookie/landing/commit/27152ab8501933f55b88700b6dac450fe54e3156))

## [1.3.2](https://github.com/Hypercookie/landing/compare/v1.3.1...v1.3.2) (2026-03-31)


### Bug Fixes

* improve Open Graph and Twitter preview meta tags ([35cbd04](https://github.com/Hypercookie/landing/commit/35cbd0450abab74a37e7ebb0da9ea333f9014476))

## [1.3.1](https://github.com/Hypercookie/landing/compare/v1.3.0...v1.3.1) (2026-03-31)


### Bug Fixes

* harden CI pipeline security and fix release-please trigger ([89beeb6](https://github.com/Hypercookie/landing/commit/89beeb69d504c55187faf617d37efaf2bf8bf65c))
* trick ([8458d5f](https://github.com/Hypercookie/landing/commit/8458d5fe0e8a4f69c787495ef35d70c148aeaf77))
* trick 2 ([d4cddb4](https://github.com/Hypercookie/landing/commit/d4cddb45f4c5e56c50ffe15d00694283c3556435))
* trick 3 ([ca00878](https://github.com/Hypercookie/landing/commit/ca0087899599b939e59ec3f276d7a0865dc5c8bd))

## [1.3.0](https://github.com/Hypercookie/landing/compare/v1.2.0...v1.3.0) (2026-03-31)


### Features

* migrate to Tailwind v4 and rework experience timeline ([39f03de](https://github.com/Hypercookie/landing/commit/39f03de1f1607af923b779affc713dd157d909ab))
