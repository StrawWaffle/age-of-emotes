// The destiny.gg profile parser, against a made-up page with the same structure
// as destiny.gg/u/<name> (the fixture is dgg-awards' test page; no real profile).
import { describe, expect, test } from 'vitest';
import { parseDggProfile, readSignature } from './dgg-profile';

const card = (signature: string) => `
<main class="wrapper public-profile">
 <div class="id-card"><div class="id-card__inner">
  <div class="id-card__face id-card__face--front">
   <div class="id-card__header">
    <span class="badge badge--primary id-card__tier"><span class="badge__text">Tier 2 Subscriber </span></span>
   </div>
   <div class="id-card__body">
    <div class="id-card__photo-column">
     <img class="id-card__photo id-card__view" src="https://cdn.destiny.gg/img/profile-photo-alien.abc.png" alt="Profile photo" />
     <div class="id-card__team id-card__view"><span class="badge badge--success"><span class="badge__text">Team PEPE</span></span></div>
    </div>
    <div class="id-card__details">
     <span class="id-card__label">Name</span>
     <div class="id-card__name id-card__view">TestChatter</div>
     <div class="id-card__since">Member since March 3, 2019</div>
     <div class="id-card__field"><span class="id-card__label">Gender</span><span class="id-card__value">Private stuff</span></div>
    </div>
   </div>
   <div class="id-card__bio"><p class="id-card__bio-text id-card__view">Posts &quot;bangers&quot; &amp; emotes, it&#039;s true.</p></div>
  </div>
  <div class="id-card__face id-card__face--back">
   <div class="id-card__signature id-card__view">${signature}</div>
  </div>
 </div></div>
</main>`;

const goodSignature = `<svg class="id-card__signature-image" viewBox="0 0 5907 1000" role="img">
  <path d="M78 15L15 78L15 985" vector-effect="non-scaling-stroke" />
  <path d="M100 200 C 1.5 2e3, 3 4, 5 6Z" /></svg>`;

describe('parseDggProfile', () => {
  test('reads the card fields and leaves out the rest', () => {
    const p = parseDggProfile(card(goodSignature), 'https://www.destiny.gg/u/TestChatter');
    expect(p).toEqual({
      name: 'TestChatter',
      url: 'https://www.destiny.gg/u/TestChatter',
      photo: 'PEPE',
      tier: 'Tier 2',
      team: 'Team PEPE',
      since: 'March 3, 2019',
      bio: 'Posts "bangers" & emotes, it\'s true.',
      signature: { viewBox: '0 0 5907 1000', paths: ['M78 15L15 78L15 985', 'M100 200 C 1.5 2e3, 3 4, 5 6Z'] },
      cpu: false,
    });
    expect(JSON.stringify(p)).not.toContain('Private stuff');
  });

  test('a page without a card is no profile', () => {
    expect(parseDggProfile('<html><body>Not found</body></html>', 'x')).toBeNull();
  });

  test('signature paths with anything but path commands are dropped', () => {
    const sig = readSignature(`<svg class="id-card__signature-image" viewBox="0 0 10 10"><path d="M1 1L2 2"/><path d="javascript:alert(1)"/><script>x</script></svg>`);
    expect(sig).toEqual({ viewBox: '0 0 10 10', paths: ['M1 1L2 2'] });
    expect(readSignature('<svg class="id-card__signature-image" viewBox="0 0 10 10"><path d="x()"/></svg>')).toBeNull();
  });
});
