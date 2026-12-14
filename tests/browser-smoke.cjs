// Optional browser regression checks. See README for setup.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const url = process.env.PREVIEW_URL || 'http://127.0.0.1:8000/';

(async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}),
  });
  const errors = [];
  const watch = page => page.on('pageerror', error => errors.push(error.message));
  const jump = async (page, target) => {
    await page.locator(`[data-section-target="${target}"]`).click();
  };
  const readCase04Layout = content => {
    const first = content.querySelector('.case-main > .intern-role').getBoundingClientRect();
    const last = content.querySelector('.case-body > p:last-child').getBoundingClientRect();
    const firstParagraph = content.querySelector('.case-body > p:first-child').getBoundingClientRect();
    const image = content.querySelector('.case-video-grid').getBoundingClientRect();
    const stats = content.querySelector('.case-main > .case-features').getBoundingClientRect();
    const picture = content.querySelector('.case-video-grid img').getBoundingClientRect();
    const borders = [getComputedStyle(content.querySelector('.case-main > .case-features'))].map(style => ({ top: style.borderTopWidth, left: style.borderLeftWidth }));
    return { topDifference: first.top - image.top, bottomDifference: picture.bottom - stats.bottom, paragraphGap: last.top - firstParagraph.bottom, subtitleGap: firstParagraph.top - first.bottom, bodyBottom: last.bottom, imageTop: image.top, rightFraction: image.width / content.getBoundingClientRect().width, leftWidth: first.width, rightWidth: image.width, borders, textScale: parseFloat(content.style.getPropertyValue('--case-text-scale')) || 1 };
  };
  // 与 main.js 的 MIN_CASE_TEXT_SCALE 一致：到下限时只要求顶部对齐、配图底部不超出正文。
  const minTextScale = 0.9;
  const checkBottom = (layout, message) => {
    assert.ok(layout.textScale >= minTextScale, `${message}: text stays readable`);
    if (layout.textScale > minTextScale + 0.001) assert.ok(Math.abs(layout.bottomDifference) < 1, message);
    else assert.ok(layout.bottomDifference < 1, `${message} (media must not extend past the text at the scale floor)`);
  };
  const checkCase04Layout = layout => {
    assert.ok(layout.rightFraction <= 0.51, 'CASE 04 right column stays at most half');
    assert.ok(layout.leftWidth > layout.rightWidth, 'CASE 04 gives more space to the text');
    assert.ok(Math.abs(layout.topDifference) < 1, 'CASE 04 slogan and image tops align');
    checkBottom(layout, 'CASE 04 picture and left stats bottoms align');
    assert.ok(Math.abs(layout.paragraphGap - 24 * layout.textScale) < 1, 'CASE 04 paragraph spacing stays fixed (24px, scaled with the text)');
    assert.ok(Math.abs(layout.paragraphGap - layout.subtitleGap) < 1, 'Paragraph and subtitle spacing match');
    assert.ok(layout.borders.every(border => parseFloat(border.top) > 0 && parseFloat(border.left) === 0), 'CASE 04 features sit under the body with a top rule like CASE X');
  };
  const readMosaicLayout = content => {
    const role = content.querySelector('.case-main > .intern-role').getBoundingClientRect();
    const stats = content.querySelector('.case-main > .case-stats').getBoundingClientRect();
    const [demo, portrait, strip] = ['demo', 'portrait', 'strip'].map(name => content.querySelector(`.case-mosaic-${name}`).getBoundingClientRect());
    return { topDifference: demo.top - role.top, portraitTopDifference: portrait.top - role.top, bottomDifference: strip.bottom - stats.bottom, rowDifference: demo.height - portrait.height, stripLeft: strip.left - demo.left, stripRight: strip.right - portrait.right, statsBottom: stats.bottom, mosaicTop: demo.top, textScale: parseFloat(content.style.getPropertyValue('--case-text-scale')) || 1 };
  };
  const checkMosaicLayout = layout => {
    assert.ok(Math.abs(layout.topDifference) < 1 && Math.abs(layout.portraitTopDifference) < 1, 'Marketing mosaic top aligns with the slogan');
    checkBottom(layout, 'Marketing mosaic bottom aligns with the left stats');
    assert.ok(Math.abs(layout.rowDifference) < 1, 'Demo video and portrait deliverable share one height');
    assert.ok(Math.abs(layout.stripLeft) < 1 && Math.abs(layout.stripRight) < 1, 'Wide deliverable spans the mosaic edges');
  };
  try {
    const fallback = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 320, height: 640 } });
    const rangeCheck = await fallback.request.get(new URL('/asset/casex/platform-demo.mp4', url).href, {
      headers: { Range: 'bytes=0-15' },
    });
    assert.equal(rangeCheck.status(), 206, 'Video seeking needs real HTTP Range support; restart an outdated preview server');
    assert.equal((await rangeCheck.body()).length, 16);
    assert.match(rangeCheck.headers()['content-range'], /^bytes 0-15\/\d+$/);
    await fallback.goto(url);
    const gallery = fallback.locator('noscript .intern-gallery').first();
    assert.equal(await gallery.isVisible(), true);
    assert.equal(await gallery.locator('img').count(), 3);
    for (const image of await gallery.locator('img').all()) {
      await image.scrollIntoViewIfNeeded();
      await image.evaluate(img => img.decode());
    }
    assert.equal(await fallback.locator('.intern-logo').first().evaluate(img => getComputedStyle(img).opacity), '1');
    assert.equal(await fallback.locator('.intern-media .fallback-video').first().isVisible(), true);
    assert.equal(await fallback.locator('.intern-media .fallback-video').first().evaluate(video => video.controls), true);
    const avatar = fallback.locator('.about-avatar img[src]');
    await avatar.scrollIntoViewIfNeeded();
    await avatar.evaluate(img => img.decode());
    assert.equal(await fallback.locator('.about-skill').first().evaluate(tag => getComputedStyle(tag).opacity), '1');
    assert.equal(await fallback.locator('.terminal-screen').evaluate(screen => screen.scrollWidth <= screen.clientWidth), true);
    await fallback.setViewportSize({ width: 844, height: 390 });
    for (const video of await fallback.locator('.case-content .fallback-video').all()) {
      assert.ok(await video.isVisible(), 'Desktop fallback videos participate in the case grid');
    }
    await fallback.close();

    // A visible launch icon may receive clicks before the deferred script has arrived.
    const slow = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    watch(slow);
    await slow.addInitScript(() => {
      if (window === window.top) localStorage.setItem('finjix-no-animation', 'true');
    });
    let releaseScript;
    const scriptGate = new Promise(resolve => { releaseScript = resolve; });
    await slow.route('**/main.js*', async route => {
      await scriptGate;
      await route.continue();
    });
    let offline = true;
    await slow.route(requestUrl => /1首页-v2-1280x718\.webp|智能GIF生成-vp9/.test(decodeURIComponent(requestUrl.pathname)),
      route => offline ? route.abort() : route.continue());
    await slow.goto(url, { waitUntil: 'commit' });
    await slow.locator('#app-launch-icon').click();
    releaseScript();
    await slow.locator('#scroll-hint').waitFor();
    await jump(slow, 'internship');
    await slow.waitForFunction(() => {
      const image = document.querySelector('#intern-gallery img');
      return image.complete && !image.naturalWidth && document.querySelector('#intern-gallery video').error;
    });
    offline = false;
    await slow.locator('#intern-gallery .intern-video-open').click();
    await slow.waitForFunction(() => document.querySelector('dialog video')?.currentTime > 0);
    await slow.keyboard.press('Escape');
    await slow.locator('dialog video').waitFor({ state: 'detached' });
    await jump(slow, 'internship');
    await slow.waitForFunction(() => document.querySelector('#intern-gallery img').naturalWidth > 0);
    const activeSlide = () => slow.locator('.media-rotator .is-active').getAttribute('alt');
    const firstSlide = await activeSlide();
    await slow.waitForFunction(alt => document.querySelector('.media-rotator .is-active').alt !== alt, firstSlide);
    await jump(slow, 'internship02');
    const pausedSlide = await activeSlide();
    await slow.waitForTimeout(3000);
    assert.equal(await activeSlide(), pausedSlide, 'Offscreen slides do not keep rotating');
    await slow.close();

    const missingScript = await browser.newPage();
    watch(missingScript);
    await missingScript.route('**/main.js*', route => route.abort());
    await missingScript.goto(url);
    await missingScript.locator('#casex-content .fallback-video[controls]').waitFor();
    assert.equal(await missingScript.locator('.project-gallery:visible').count(), 1);
    assert.equal(await missingScript.locator('.about-avatar img[src]').count(), 1);
    await missingScript.close();

    for (const width of [320, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 720 } });
      watch(page);
      // Use the actual preview server: mocking media responses masks Range/seek bugs.
      await page.addInitScript(() => {
        // Init scripts also run in the sandboxed playable iframe, which has no storage access.
        if (window !== window.top) return;
        localStorage.setItem('finjix-no-animation', 'true');
        localStorage.setItem('finjix-skip-power-start', 'true');
      });
      await page.goto(url);
      await page.locator('#scroll-hint').waitFor({ state: 'visible' });
      const sectionNav = page.getByRole('navigation', { name: '页面目录' });
      assert.equal(await sectionNav.getByRole('button').count(), 10);
      const navBox = await sectionNav.boundingBox();
      assert.ok(navBox.x < 30 && navBox.y < 60, 'Section navigation stays in the upper left');
      if (width === 320) {
        await sectionNav.locator('[data-section-target="about"]').focus();
        assert.ok(await sectionNav.evaluate(nav => nav.scrollLeft > 0), 'Keyboard focus exposes later targets on narrow screens');
        await sectionNav.locator('[data-section-target="welcome"]').focus();
      }
      await sectionNav.hover({ position: { x: 20, y: 10 } });
      await page.mouse.wheel(0, 200);
      await page.waitForTimeout(100);
      assert.equal(await page.locator('#intern-section').isVisible(), false, 'Directory wheel must not advance');
      await page.locator('#settings-menu-toggle').click();
      assert.equal(await page.locator('#terminal-settings-menu [data-section-target]').count(), 0);
      await page.locator('#terminal-settings-menu').hover();
      await page.mouse.wheel(0, 200);
      await page.waitForTimeout(100);
      assert.equal(await page.locator('#intern-section').isVisible(), false, 'Menu wheel must not advance');
      await page.keyboard.press('Escape');
      await page.locator('#terminal-window').focus();
      await page.keyboard.press('Enter');
      await page.locator('#intern-gallery').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#intern02-section').isVisible(), false);
      await page.locator('.intern-image-open').first().click();
      await page.locator('#intern-image-viewer[open]').waitFor();
      await page.locator('#intern-image-viewer-stage').hover();
      await page.mouse.wheel(0, -400);
      await page.waitForTimeout(100);
      assert.equal(await page.locator('#intern-image-viewer-stage').evaluate(stage => stage.classList.contains('is-zoomed')), true);
      await page.keyboard.press('Escape');
      await page.locator('#intern-image-viewer').waitFor({ state: 'hidden' });
      await page.locator('#intern-image-viewer-image[src]').waitFor({ state: 'detached' });
      await page.waitForTimeout(450); // Ignore the intentional post-close navigation guard.
      await page.locator('#terminal-window').focus();
      await page.keyboard.press('Enter');
      await page.locator('#intern02-media').waitFor({ state: 'visible' });
      const row = await page.locator('#intern02-content .intern-media-row').evaluate(element => {
        const videos = [...element.querySelectorAll('video')].map(v => v.getBoundingClientRect());
        return { heights: videos.map(v => v.height), gap: element.getBoundingClientRect().right - videos.at(-1).right };
      });
      assert.equal(row.heights.length, 3);
      assert.ok(Math.max(...row.heights) - Math.min(...row.heights) < 1, 'All three internship videos share a height');
      if (width <= 700) assert.ok(Math.abs(row.gap) < 1, 'No empty column on mobile');
      await page.locator('#intern02-media .intern-video-open').click();
      await page.locator('#intern-video-viewer[open]').waitFor();
      const video = page.locator('#intern-video-viewer video');
      assert.equal(await video.evaluate(element => element.controls), false);
      assert.equal(await video.evaluate(element => element.muted), false);
      assert.equal(await video.getAttribute('aria-hidden'), null);
      await page.waitForFunction(() => {
        const video = document.querySelector('#intern-video-viewer video');
        return video && !video.paused && video.duration > 0;
      });
      await video.click({ position: { x: 10, y: 10 } });
      assert.equal(await video.evaluate(element => element.paused), true);
      assert.equal(await page.locator('#intern-video-viewer').evaluate(dialog => dialog.open), true);
      assert.equal(await page.locator('#video-viewer-toggle').getAttribute('aria-label'), '播放视频');
      const progress = page.locator('#video-viewer-progress');
      assert.equal(await progress.isVisible(), true);
      assert.equal(await page.locator('#video-viewer-time').count(), 0);
      assert.equal(await page.locator('#video-viewer-toggle svg').count(), 2);
      assert.equal(await page.locator('#video-viewer-toggle').innerText(), '');
      await progress.evaluate(input => {
        input.value = String(Number(input.max) / 2);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await page.waitForFunction(() => {
        const video = document.querySelector('#intern-video-viewer video');
        return !video.seeking && Math.abs(video.currentTime - video.duration / 2) < 0.2;
      });
      assert.equal(await video.evaluate(element => element.paused), true, 'Seeking must preserve pause');
      await progress.focus();
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.locator('#intern-video-viewer').evaluate(dialog => dialog.open), true);
      const dragProgress = async () => {
        const bounds = await progress.boundingBox();
        await page.mouse.move(bounds.x + bounds.width * 0.25, bounds.y + bounds.height / 2);
        await page.mouse.down();
        await page.mouse.move(bounds.x + bounds.width * 0.65, bounds.y + bounds.height / 2, { steps: 8 });
        await page.waitForTimeout(200);
        assert.equal(await video.evaluate(element => element.paused), true, 'Pause decoding during a scrub');
        const target = await progress.inputValue();
        await video.evaluate(element => element.dispatchEvent(new Event('timeupdate')));
        assert.equal(await progress.inputValue(), target, 'Playback updates must not overwrite a dragged slider');
        await page.mouse.up();
        await page.waitForFunction(target => {
          const video = document.querySelector('#intern-video-viewer video');
          return !video.seeking && Math.abs(video.currentTime - Number(target)) < 0.8;
        }, target);
        assert.equal(await page.locator('#intern-video-viewer').evaluate(dialog => dialog.open), true);
      };
      await dragProgress();
      assert.equal(await video.evaluate(element => element.paused), true, 'Paused scrub must stay paused');
      await page.waitForTimeout(300);
      await video.click({ position: { x: 10, y: 10 } });
      assert.equal(await video.evaluate(element => element.paused), false);
      await dragProgress();
      await page.waitForFunction(() => !document.querySelector('#intern-video-viewer video').paused);
      await page.waitForTimeout(300);
      await video.hover({ position: { x: 10, y: 10 } });
      assert.equal(await page.locator('#video-viewer-toggle').evaluate(button => getComputedStyle(button).opacity), '0', 'Hover must not show the central icon during playback');
      await video.click({ position: { x: 10, y: 10 } });
      assert.equal(await video.evaluate(element => element.paused), true);
      assert.equal(await page.locator('.media-viewer-close').count(), 0);
      if (width > 700) await page.mouse.click(1, 1);
      else await page.keyboard.press('Escape');
      await page.locator('#intern-video-viewer').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#video-viewer-controls').isVisible(), false);
      assert.equal(await page.locator('#intern02-media .intern-video-open video').evaluate(element => element.controls), false);
      assert.equal(await page.locator('#scroll-hint').isVisible(), true, 'Showcase follows internship 02');
      assert.equal(await page.locator('.terminal-screen').evaluate(screen => screen.scrollWidth <= screen.clientWidth), true);
      await jump(page, 'casex');
      await page.locator('#casex-content').waitFor({ state: 'visible' });
      await page.locator('#scroll-hint').waitFor({ state: 'visible' });
      assert.equal(await page.locator('.terminal-screen').evaluate(screen => screen.scrollWidth <= screen.clientWidth), true);
      // Reproduce CASE X: the displayed slider AND decoded video frames must start at the midpoint.
      await page.locator('#casex-content .intern-video-open').click();
      await page.waitForFunction(() => document.querySelector('#intern-video-viewer video')?.duration > 0);
      await page.locator('#intern-video-viewer video').evaluate(element => element.pause());
      const midpoint = await page.locator('#intern-video-viewer video').evaluate(element => element.duration / 2);
      await progress.evaluate((input, target) => {
        input.value = String(target);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }, midpoint);
      await page.waitForFunction(target => {
        const video = document.querySelector('#intern-video-viewer video');
        return !video.seeking && Math.abs(video.currentTime - target) < 0.2;
      }, midpoint);
      await page.evaluate(() => {
        const video = document.querySelector('#intern-video-viewer video');
        window.testDecodedFrame = new Promise(resolve => video.requestVideoFrameCallback((_, frame) => resolve(frame.mediaTime)));
      });
      await page.locator('#video-viewer-toggle').click();
      const decodedTime = await page.evaluate(() => window.testDecodedFrame);
      assert.ok(Math.abs(decodedTime - midpoint) < 1, 'Actual decoded frame must be from the midpoint, not the start');
      await page.waitForFunction(target => {
        const video = document.querySelector('#intern-video-viewer video');
        const slider = document.querySelector('#video-viewer-progress');
        return !video.paused && video.currentTime > target + 0.3 && Math.abs(Number(slider.value) - video.currentTime) < 0.5;
      }, midpoint);
      await page.keyboard.press('Escape');
      await page.locator('#intern-video-viewer').waitFor({ state: 'hidden' });
      await jump(page, 'case01');
      await page.locator('#case01-content').waitFor({ state: 'visible' });
      await page.waitForFunction(() => [...document.querySelectorAll('#case01-content .intern-media')].every(media => media.classList.contains('is-visible')));
      await page.locator('#scroll-hint').waitFor({ state: 'visible' });
      assert.equal(await page.locator('.terminal-screen').evaluate(screen => screen.scrollWidth <= screen.clientWidth), true);
      await page.waitForTimeout(100); // Let the ResizeObserver size the media column first.
      const mosaicLayout = await page.locator('#case01-content').evaluate(readMosaicLayout);
      if (width > 700) checkMosaicLayout(mosaicLayout);
      else assert.ok(mosaicLayout.mosaicTop >= mosaicLayout.statsBottom, 'Marketing mosaic stacks below the text on mobile');
      await page.locator('#case01-content .case-mosaic-portrait .intern-image-open').click();
      await page.locator('#intern-image-viewer[open]').waitFor();
      await page.keyboard.press('Escape');
      await page.locator('#intern-image-viewer').waitFor({ state: 'hidden' });
      await page.locator('.case-mosaic-strip .intern-image-open').click();
      const wide = await page.locator('#intern-image-viewer[open]').boundingBox();
      assert.equal(wide.width, width <= 700 ? width : width * 0.625, 'Wide preview respects the mobile breakpoint');
      await page.keyboard.press('Escape');
      await page.locator('#intern-image-viewer-image[src]').waitFor({ state: 'detached' });
      await jump(page, 'case03');
      await page.locator('#case03-content').waitFor({ state: 'visible' });
      await page.locator('#scroll-hint').waitFor({ state: 'visible' });
      await jump(page, 'case04');
      await page.locator('#case04-content').waitFor({ state: 'visible' });
      await page.locator('#scroll-hint').waitFor({ state: 'visible' });
      await page.waitForTimeout(100);
      const case04Layout = await page.locator('#case04-content').evaluate(readCase04Layout);
      if (width > 700) {
        checkCase04Layout(case04Layout);
      } else {
        assert.ok(case04Layout.imageTop >= case04Layout.bodyBottom, 'CASE 04 remains stacked on mobile');
      }
      await page.locator('#scroll-hint').waitFor({ state: 'visible' });
      await page.waitForTimeout(450); // Ignore the intentional post-close navigation guard.
      await page.locator('#terminal-window').focus();
      await page.keyboard.press('Enter');
      await page.locator('#about-content .about-skills').waitFor({ state: 'visible' });
      await page.waitForFunction(() => document.querySelector('.about-avatar img').naturalWidth > 0
        && document.querySelector('.about-avatar').classList.contains('is-visible')
        && document.querySelector('.about-skills').classList.contains('is-visible'));
      assert.equal(await page.locator('.about-contact').innerText().then(text => text.includes('zf2857@qq.com')), true);
      assert.equal(await page.locator('#about-section a').count(), 0, 'Contact info is plain text');
      assert.equal(await page.locator('#terminal-ready').isVisible(), false, 'No prompt after the last section');
      assert.equal(await page.locator('#scroll-hint').isVisible(), false, 'Last section has no continue hint');
      assert.equal(await page.locator('.terminal-screen').evaluate(screen => screen.scrollWidth <= screen.clientWidth), true);

      await sectionNav.locator('[data-section-target="about"][aria-current="location"]').waitFor();
      await page.locator('#case02-section').evaluate(section => {
        const screen = section.closest('.terminal-screen');
        screen.scrollTop += section.getBoundingClientRect().top - screen.getBoundingClientRect().top;
      });
      const scrolledItem = sectionNav.locator('[data-section-target="case02"][aria-current="location"]');
      await scrolledItem.waitFor();
      assert.equal(await sectionNav.locator('[aria-current="location"]').count(), 1);
      assert.ok(await scrolledItem.evaluate(button => {
        const nav = button.closest('nav');
        const left = nav.getBoundingClientRect().left;
        const item = button.getBoundingClientRect();
        return item.left >= left - 1 && item.right <= left + nav.clientWidth + 1;
      }), 'The current directory entry stays visible in a scrolling directory');
      await page.locator('.terminal-screen').evaluate(screen => { screen.scrollTop = screen.scrollHeight; });
      await sectionNav.locator('[data-section-target="about"][aria-current="location"]').waitFor();

      await jump(page, 'welcome');
      await sectionNav.locator('[data-section-target="welcome"][aria-current="location"]').waitFor();
      assert.equal(await page.locator('#cat-command').isVisible(), true);
      await page.close();
    }

    const alignment = await browser.newPage();
    watch(alignment);
    await alignment.addInitScript(() => {
      if (window !== window.top) return;
      localStorage.setItem('finjix-no-animation', 'true');
      localStorage.setItem('finjix-skip-power-start', 'true');
    });
    await alignment.goto(url);
    await jump(alignment, 'case04');
    await alignment.locator('#scroll-hint').waitFor({ state: 'visible' });
    for (const width of [800, 1024, 1751, 1920, 2560, 1280]) {
      await alignment.setViewportSize({ width, height: 950 });
      await alignment.waitForTimeout(400); // Column widths are recomputed ~150ms after resizing stops.
      checkCase04Layout(await alignment.locator('#case04-content').evaluate(readCase04Layout));
    }
    await jump(alignment, 'case01');
    await alignment.locator('#case01-content').waitFor({ state: 'visible' });
    for (const width of [800, 1024, 1751, 1920, 2560, 1280]) {
      await alignment.setViewportSize({ width, height: 950 });
      await alignment.waitForTimeout(400); // Column widths are recomputed ~150ms after resizing stops.
      checkMosaicLayout(await alignment.locator('#case01-content').evaluate(readMosaicLayout));
    }
    await alignment.setViewportSize({ width: 844, height: 390 });
    await alignment.locator('#settings-menu-toggle').click();
    const menuBox = await alignment.locator('#terminal-settings-menu').boundingBox();
    assert.ok(menuBox.y >= 0 && menuBox.y + menuBox.height <= 391, 'Settings menu fits a short viewport');
    assert.equal(await alignment.locator('#terminal-window').evaluate(element => element.scrollTop), 0, 'Opening the menu must not shift the window');
    await alignment.keyboard.press('Escape');
    await jump(alignment, 'about');
    await alignment.waitForTimeout(500);
    const offscreenPlaying = await alignment.evaluate(() => {
      const screen = document.querySelector('.terminal-screen').getBoundingClientRect();
      return [...document.querySelectorAll('.terminal-screen video')].filter(video => {
        const rect = video.getBoundingClientRect();
        return !video.paused && (rect.bottom <= screen.top || rect.top >= screen.bottom);
      }).length;
    });
    assert.equal(offscreenPlaying, 0, 'Jumping must not play videos revealed off screen');
    for (const width of [320, 701, 1440, 844]) {
      await alignment.setViewportSize({ width, height: 390 });
      await alignment.waitForTimeout(350);
      const offset = await alignment.locator('#about-section').evaluate(section =>
        section.getBoundingClientRect().top - section.closest('.terminal-screen').getBoundingClientRect().top);
      assert.ok(Math.abs(offset) <= 2, `ABOUT ME stays aligned after resizing to ${width}px (offset ${offset})`);
    }
    await jump(alignment, 'case02');
    for (const kind of ['image', 'video']) {
      await alignment.locator(`#case02-videos .intern-${kind}-open`).click();
      const dialog = alignment.locator('dialog[open]');
      const bounds = await dialog.boundingBox();
      const media = await dialog.locator('img, video').boundingBox();
      assert.ok(media.y >= bounds.y && media.y + media.height <= bounds.y + bounds.height + 1,
        `Portrait ${kind} fits within a short desktop window`);
      await alignment.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
    }
    await alignment.close();

    const fullAnimation = await browser.newPage();
    watch(fullAnimation);
    await fullAnimation.goto(url);
    await fullAnimation.locator('#app-launch-icon').click();
    await fullAnimation.locator('#scroll-hint').waitFor({ state: 'visible' });
    await fullAnimation.locator('#terminal-window').focus();
    await fullAnimation.keyboard.press('Enter');
    await fullAnimation.locator('#scroll-hint').waitFor({ state: 'visible' });
    assert.equal(await fullAnimation.locator('#intern-gallery').isVisible(), true);
    await fullAnimation.locator('#terminal-window').focus();
    await fullAnimation.keyboard.press('Enter');
    await fullAnimation.waitForFunction(() => !document.querySelector('#terminal-window').classList.contains('is-typing'));
    assert.equal(await fullAnimation.locator('#intern02-media').isVisible(), true);
    await fullAnimation.locator('#scroll-hint').waitFor({ state: 'visible' });
    await fullAnimation.close();

    const animated = await browser.newPage();
    watch(animated);
    await animated.goto(url);
    await animated.locator('#app-launch-icon').click();
    await animated.locator('#settings-menu-toggle').click();
    await animated.locator('#animation-toggle').uncheck();
    await animated.keyboard.press('Escape');
    await animated.locator('#scroll-hint').waitFor({ state: 'visible' });
    assert.equal(await animated.evaluate(() => localStorage.getItem('finjix-no-animation')), 'true');
    await animated.reload();
    assert.equal(await animated.locator('html').evaluate(html => html.classList.contains('no-animation')), true);
    await animated.locator('#app-launch-icon').click();
    await animated.locator('#scroll-hint').waitFor({ state: 'visible' });
    await animated.locator('#settings-menu-toggle').click();
    await animated.locator('#animation-toggle').check();
    await animated.keyboard.press('Escape');
    await animated.locator('#terminal-window').focus();
    await animated.keyboard.press('Enter');
    await animated.locator('#terminal-window.is-typing').waitFor();
    assert.equal(await animated.locator('#animation-toggle').isChecked(), true, 'Sequential navigation keeps animations enabled');
    await jump(animated, 'internship02');
    assert.equal(await animated.locator('#animation-toggle').isChecked(), false);
    assert.equal(await animated.locator('html.no-animation').count(), 1);
    assert.equal(await animated.evaluate(() => localStorage.getItem('finjix-no-animation')), 'false', 'Jump preserves the manual preference');
    assert.equal(await animated.locator('#intern02-media').isVisible(), true);
    // 跳转会完整显示上方的板块：被打断的第一段不能停在打了一半的状态。
    assert.equal(await animated.locator('#intern-gallery').isVisible(), true, 'Cancelled section must be completed by the jump');
    assert.match(await animated.locator('#intern-content .intern-description').innerText(), /覆盖 20\+ 个业务模块$/);
    assert.equal(await animated.locator('#intern-section .intern-logo').evaluate(img => img.classList.contains('is-visible')), true);
    await animated.waitForFunction(() => !document.querySelector('#terminal-window').classList.contains('is-typing'));
    await animated.keyboard.press('Enter');
    assert.equal(await animated.locator('.project-gallery:visible').count(), 1, 'The next section also skips typing');
    await animated.reload();
    await animated.locator('#app-launch-icon').click();
    await animated.locator('#terminal-window.is-typing').waitFor();
    assert.equal(await animated.locator('#animation-toggle').isChecked(), true, 'Reload restores the manual preference');
    await jump(animated, 'internship');
    await animated.locator('#settings-menu-toggle').click();
    await animated.locator('#animation-toggle').check();
    await animated.keyboard.press('Escape');
    assert.equal(await animated.locator('html.no-animation').count(), 0, 'Animation can be restored after a jump');
    assert.equal(await animated.evaluate(() => localStorage.getItem('finjix-no-animation')), 'false');
    await animated.close();

    const blocked = await browser.newPage();
    watch(blocked);
    await blocked.addInitScript(() => {
      Storage.prototype.getItem = Storage.prototype.setItem = () => { throw new Error('Storage blocked'); };
    });
    await blocked.goto(url);
    await blocked.locator('#app-launch-icon').click();
    await blocked.locator('#settings-menu-toggle').click();
    await blocked.locator('#animation-toggle').uncheck();
    await blocked.keyboard.press('Escape');
    await blocked.locator('#scroll-hint').waitFor({ state: 'visible' });
    await blocked.locator('#settings-menu-toggle').click();
    await blocked.locator('#animation-toggle').check();
    await blocked.keyboard.press('Escape');
    await jump(blocked, 'case04');
    assert.equal(await blocked.locator('#animation-toggle').isChecked(), false);
    assert.equal(await blocked.locator('#case04-content').isVisible(), true);
    await blocked.close();

    const media = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    watch(media);
    await media.addInitScript(() => {
      if (window !== window.top) return;
      localStorage.setItem('finjix-no-animation', 'true');
      localStorage.setItem('finjix-skip-power-start', 'true');
    });
    const videoRequests = [];
    media.on('request', request => {
      if (/\.(mp4|webm)$/.test(new URL(request.url()).pathname)) videoRequests.push(request.url());
    });
    let playableRequests = 0;
    await media.route(requestUrl => decodeURIComponent(requestUrl.pathname).endsWith('/拉网捕鱼-data.js'), route => {
      playableRequests += 1;
      return route.abort();
    });
    await media.goto(url);
    await media.locator('#scroll-hint').waitFor({ state: 'visible' });
    assert.deepEqual(videoRequests, [], 'Welcome does not preload video bodies');
    await jump(media, 'about');
    await media.locator('#about-content').waitFor();
    assert.equal(await media.locator('video[src]').count(), 0, 'Skipping sections does not initialize their video players');
    assert.deepEqual(videoRequests, []);
    await jump(media, 'casex');
    const inlineVideo = media.locator('#casex-section video[data-src]');
    await inlineVideo.scrollIntoViewIfNeeded();
    await media.waitForFunction(() => document.querySelector('#casex-section video')?.currentTime > 0);
    const previewRequest = media.waitForRequest(request => decodeURIComponent(new URL(request.url()).pathname).endsWith('/拉网捕鱼-data.js'));
    await jump(media, 'case03');
    const playableButton = media.locator('.case-playable .intern-video-open');
    await playableButton.scrollIntoViewIfNeeded();
    await previewRequest;
    await media.locator('.case-playable iframe[src]').waitFor({ state: 'detached' });
    await media.waitForFunction(() => document.querySelector('#casex-section video')?.paused);
    await media.locator('#casex-section video[src]').waitFor({ state: 'detached', timeout: 22000 });
    assert.equal(playableRequests, 1, 'A failed preview leaves its poster without retrying while visible');
    assert.equal(await media.locator('.case-playable-poster').isVisible(), true);
    await playableButton.click();
    const playableDialog = media.locator('#intern-video-viewer[open]');
    await playableDialog.frameLocator('iframe').locator('#ld-retry').waitFor();
    await media.keyboard.press('Escape');
    await playableDialog.waitFor({ state: 'detached' });
    await jump(media, 'casex');
    await inlineVideo.scrollIntoViewIfNeeded();
    await media.waitForFunction(() => document.querySelector('#casex-section video')?.currentTime > 0);
    await media.close();

    assert.deepEqual(errors, []);
    console.log('Browser regression checks passed (desktop, 320px, no JS, settings, media lifecycle, cancellation, blocked storage).');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
