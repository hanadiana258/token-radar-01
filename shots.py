import asyncio, os
from playwright.async_api import async_playwright

async def main():
    base = os.path.abspath('out/dashboard/index.html')
    async with async_playwright() as pw:
        b = await pw.chromium.launch()
        pg = await b.new_page(viewport={'width':1400,'height':1000})
        # 1: board
        await pg.goto('file://'+base)
        await pg.wait_for_timeout(600)
        await pg.screenshot(path='screenshots/1-board.png')
        # 2: detail of rank 1
        top = await pg.evaluate("R.rows[0].slug")
        await pg.goto('file://'+base+'#detail/'+top)
        await pg.wait_for_timeout(600)
        await pg.screenshot(path='screenshots/2-detail.png')
        # 3: filtered view (Lending preset via #filtered) plus wage view toggle
        await pg.goto('file://'+base+'#filtered')
        await pg.wait_for_timeout(400)
        await pg.click('#v-wage')
        await pg.wait_for_timeout(600)
        await pg.screenshot(path='screenshots/3-filtered.png')
        await b.close()

asyncio.run(main())
