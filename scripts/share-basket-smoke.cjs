const assert = require('node:assert/strict');

const viewport = {width: 390, height: 844};

async function openBasket(page, count) {
  await page.locator('.card').first().waitFor();
  await page.locator('#basketTop').click();
  await page.getByRole('heading', {name: `Share Basket (${count}/10)`, exact: true}).waitFor();
}

async function shareBasket(page, ids) {
  await page.getByRole('button', {name: 'Share with Guest', exact: true}).click();
  const qr = page.getByRole('img', {name: 'QR code to open selected eateries'});
  await qr.waitFor();
  assert.equal(await qr.count(), 1, 'Generate one QR for the whole basket');
  assert(await qr.locator('path').getAttribute('d'), 'QR must have a rendered pattern');
  const link = new URL(await page.locator('.urltext').innerText());
  assert.equal(link.origin, new URL(page.url()).origin, 'Shared link must stay on the test origin');
  assert.equal(link.hash, '', 'Shared link must omit the fragment');
  assert.deepEqual(link.searchParams.get('share').split(','), ids, 'Share IDs in add order');
  return link;
}

async function verifyGuest(page, count, names) {
  await page.getByRole('heading', {name: `Dining suggestions (${count})`, exact: true}).waitFor();
  assert.deepEqual(await page.locator('.card h2').allTextContents(), names, 'Guest sees the selected names in order');
  for (const selector of ['#navBack', '#navHome', '#basketTop']) {
    assert(await page.locator(selector).isHidden(), 'Guest navigation must hide ' + selector);
  }
}

async function verifyShareBasket(browser, url) {
  const guideContext = await browser.newContext({viewport});
  const guestContext = await browser.newContext({viewport});
  try {
    await guideContext.grantPermissions(['clipboard-read', 'clipboard-write'], {origin: new URL(url).origin});
    const guide = await guideContext.newPage();
    const guest = await guestContext.newPage();
    const errors = [];
    for (const page of [guide, guest]) page.on('pageerror', error => errors.push(error.message));
    await guide.goto(url);
    await openBasket(guide, 0);
    assert(await guide.getByRole('button', {name: 'Clear', exact: true}).isDisabled());
    assert(await guide.getByRole('button', {name: 'Share with Guest', exact: true}).isDisabled());
    await guide.getByRole('button', {name: /Explore/}).click();

    const cards = guide.locator('.card');
    const ids = (await cards.locator('button[data-action="basket"]').evaluateAll(buttons => buttons.map(button => button.dataset.id))).slice(0, 11);
    assert.equal(new Set(ids).size, 11, 'Prepare eleven distinct eateries');
    const names = (await cards.locator('h2').allTextContents()).slice(0, 11).map(name => name.trim());
    const toggle = id => cards.locator(`button[data-action="basket"][data-id="${id}"]`);
    await toggle(ids[0]).click();
    assert.match(await toggle(ids[0]).innerText(), /Added/);
    await toggle(ids[0]).click();
    assert.equal(await guide.locator('#basketCount').innerText(), '0');
    for (const id of ids.slice(0, 10)) await toggle(id).click();

    const limit = guide.waitForEvent('dialog').then(async dialog => {
      const message = dialog.message();
      await dialog.dismiss();
      return message;
    });
    await toggle(ids[10]).click();
    assert.match(await limit, /up to 10 eateries/);
    await openBasket(guide, 10);
    assert.deepEqual(await guide.locator('.basketitem strong').allTextContents(), names.slice(0, 10));

    const fullLink = await shareBasket(guide, ids.slice(0, 10));
    await guide.bringToFront();
    const copy = guide.waitForEvent('dialog').then(async dialog => {
      const message = dialog.message();
      await dialog.dismiss();
      return message;
    });
    await guide.getByRole('button', {name: 'Copy Link', exact: true}).click();
    assert.equal(await copy, 'Link copied');
    assert.equal(await guide.evaluate(() => navigator.clipboard.readText()), fullLink.href);

    await guest.goto(fullLink.href);
    await verifyGuest(guest, 10, names.slice(0, 10));
    assert(await guest.getByRole('link', {name: /Directions/}).first().isVisible());
    assert(await guest.getByRole('button', {name: 'Copy Address', exact: true}).first().isVisible());
    await guest.reload();
    await verifyGuest(guest, 10, names.slice(0, 10));
    await guest.goto(new URL('?share=invalid,MBA-DINE-9999', url).href);
    await verifyGuest(guest, 0, []);
    await guest.getByText(/This shared dining link has no available restaurant suggestions/).waitFor();

    await guide.waitForFunction(() => navigator.serviceWorker.controller !== null, null, {timeout: 15000});
    await guideContext.setOffline(true);
    await guide.reload();
    await guide.getByText('Offline · cached content', {exact: true}).waitFor();
    await openBasket(guide, 10);
    await guide.getByRole('button', {name: 'Remove', exact: true}).first().click();
    const reducedLink = await shareBasket(guide, ids.slice(1, 10));
    await guest.goto(reducedLink.href);
    await verifyGuest(guest, 9, names.slice(1, 10));

    await guideContext.setOffline(false);
    await guide.reload();
    await openBasket(guide, 9);
    await guide.getByRole('button', {name: 'Clear', exact: true}).click();
    await guide.reload();
    await openBasket(guide, 0);
    assert(await guide.getByRole('button', {name: 'Share with Guest', exact: true}).isDisabled());
    await guest.goto(fullLink.href);
    await verifyGuest(guest, 10, names.slice(0, 10));
    assert.deepEqual(errors, [], 'Share Basket must run without page errors');
    console.log('PASS: Share Basket limit, ordering, clipboard link, guest isolation, offline QR rendering, and reset');
  } finally {
    await Promise.all([guideContext.close(), guestContext.close()]);
  }
}

module.exports = verifyShareBasket;
