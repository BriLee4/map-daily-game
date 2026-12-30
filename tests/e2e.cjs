const { chromium } = require("playwright");
const OUT = process.env.OUT ?? __dirname + "/../.shots";
require("fs").mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE ?? "http://localhost:5173";
const check = (c, m) => { if (!c) { console.error("FAIL:", m); process.exitCode = 1; } else console.log("ok -", m); };
(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const errors = [];
  const mk = async (w, h) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => m.type() === "error" && errors.push("console: " + m.text()));
    return p;
  };
  const host = await mk(1366, 768);
  await host.goto(BASE + "/host");
  // Random filters: the count and the round limit follow the choice
  await host.getByText(/^\d{3} places match\.$/).waitFor();
  await host.getByLabel("Where").selectOption("South America");
  await host.getByLabel("Difficulty").selectOption({ label: "Well known" });
  await host.getByText("5 places match, so up to 5 rounds.").waitFor();
  check((await host.getByLabel(/^Rounds/).getAttribute("max")) === "5", "round slider is capped at the matching places");
  await host.screenshot({ path: OUT + "/00-filters.png" });
  await host.getByLabel("Difficulty").selectOption({ label: "Hard to place" });
  await host.getByText("No places match").waitFor();
  check(await host.getByRole("button", { name: /Create game/ }).isDisabled(), "can't create a game when nothing matches");

  // Teacher creates a custom game
  await host.getByRole("tab", { name: "Pick places" }).click();
  for (const c of ["Brazil", "Mongolia", "Egypt"]) {
    await host.getByLabel("Search countries").fill(c);
    await host.locator(".matches button", { hasText: c }).first().waitFor();
    await host.getByLabel("Search countries").press("Enter");
  }
  await host.selectOption("select", "15");
  await host.screenshot({ path: OUT + "/01-dashboard.png" });
  await host.getByRole("button", { name: /Create game/ }).click();
  await host.waitForURL(/\/host\/party\//);
  const code = host.url().split("/").pop();
  console.log("code", code);

  const names = ["Ava", "Ben", "Chloe"];
  const kids = [];
  for (const n of names) {
    const k = n === "Ava" ? await mk(390, 844) : await mk(1280, 720);
    await k.goto(BASE + "/join/" + code);
    await k.getByLabel("Nickname").fill(n);
    await k.getByRole("button", { name: "Join" }).click();
    await k.getByText("You're in!").waitFor();
    kids.push(k);
  }
  await host.getByText("3 players").waitFor();
  await host.screenshot({ path: OUT + "/02-lobby.png" });
  await kids[0].screenshot({ path: OUT + "/03-student-lobby.png" });

  for (let round = 0; round < 2; round++) {
    if (round === 0) await host.getByRole("button", { name: "Start game" }).click();
    else await host.getByRole("button", { name: "Next round" }).click();
    for (const k of kids) await k.getByText("Tap the globe").waitFor();
    await kids[0].waitForTimeout(4000); // let map render
    // each kid taps a different spot then locks in
    const spots = [[0.42, 0.62], [0.45, 0.6], [0.6, 0.4]];
    for (let i = 0; i < kids.length; i++) {
      const box = await kids[i].locator(".play-globe canvas").boundingBox();
      await kids[i].mouse.click(box.x + box.width * spots[i][0], box.y + box.height * spots[i][1]);
      await kids[i].getByRole("button", { name: "Lock in guess" }).waitFor();
    }
    if (round === 0) await kids[0].screenshot({ path: OUT + "/04-student-question.png" });
    if (round === 0) await host.screenshot({ path: OUT + "/05-host-question.png" });
    if (round === 1) {
      await host.getByRole("button", { name: "Pause" }).click();
      for (const k of kids) await k.getByText("Your teacher paused the game.").waitFor();
      check((await kids[0].getByRole("button", { name: "Lock in guess" }).count()) === 0, "students can't lock in while paused");
      const before = Number(await host.getByRole("timer").innerText());
      await host.getByRole("button", { name: "Add 15 seconds" }).click();
      await host.waitForTimeout(1500);
      check(Number(await host.getByRole("timer").innerText()) === before + 15, "+15 seconds shows on the stopped clock");
      await host.screenshot({ path: OUT + "/05b-host-paused.png" });
      await kids[0].screenshot({ path: OUT + "/05c-phone-paused.png" });
      await kids[1].screenshot({ path: OUT + "/05d-student-paused.png" });
      // leave and come back: the dashboard offers the running game, still paused
      await host.goto(BASE + "/host");
      const running = host.locator(".live-games li", { hasText: code });
      await running.waitFor();
      await host.screenshot({ path: OUT + "/05e-dashboard-live.png" });
      await running.getByRole("button", { name: "Back to game" }).click();
      await host.getByRole("button", { name: "Resume" }).click();
    }
    for (const k of kids) await k.getByRole("button", { name: "Lock in guess" }).click();
    // all locked -> auto heatmap
    await host.getByRole("button", { name: "Reveal answer" }).waitFor({ timeout: 5000 });
    await host.waitForTimeout(800);
    if (round === 0) await host.screenshot({ path: OUT + "/06-host-heatmap.png" });
    await host.getByRole("button", { name: "Reveal answer" }).click();
    await host.getByText(/^It's /).waitFor();
    await host.waitForTimeout(2200);
    await host.screenshot({ path: OUT + `/07-host-reveal-r${round + 1}.png` });
    await kids[0].waitForTimeout(500);
    await kids[0].screenshot({ path: OUT + `/08-student-reveal-r${round + 1}.png` });
    console.log("round", round + 1, await kids[0].locator(".result-card").innerText());
  }
  // the last place gets skipped, which ends the game
  await host.getByRole("button", { name: "Next round" }).click();
  await host.getByRole("button", { name: "Skip" }).click();
  await host.getByRole("heading", { name: "Skip Egypt?" }).waitFor();
  await host.screenshot({ path: OUT + "/08b-host-skip.png" });
  await host.getByRole("button", { name: "Skip it" }).click();
  await host.locator(".podium").waitFor();
  await host.screenshot({ path: OUT + "/09-host-final.png" });
  await kids[1].getByText(/You finished/).waitFor();
  await kids[1].screenshot({ path: OUT + "/10-student-final.png", fullPage: true });
  await kids[0].screenshot({ path: OUT + "/10b-phone-final.png", fullPage: true });
  const recap = await kids[0].locator(".my-rounds li").allInnerTexts();
  check(recap.length === 3 && /Egypt[^]*Skipped/.test(recap[2]), "student sees their own rounds, with the skipped one marked");
  check(/Egypt[^]*Skipped/.test(await host.locator(".class-report tbody tr").last().innerText()), "class report lists the skipped place last");
  // dashboard history + CSV
  await host.goto(BASE + "/host");
  await host.getByRole("button", { name: "Results" }).first().click();
  await host.waitForTimeout(500);
  await host.screenshot({ path: OUT + "/11-dashboard-history.png" });
  await host.getByRole("button", { name: /^Replay the/ }).click();
  await host.getByText(/^Loaded the hardest places/).waitFor();
  check((await host.locator(".picked li").count()) === 2, "replaying the hardest fills the new game");
  await host.waitForTimeout(700);
  await host.screenshot({ path: OUT + "/11b-replay.png" });
  const games = await (await host.request.get(BASE + "/api/host/games")).json();
  const csv = await (await host.request.get(BASE + `/api/host/games/${games.games[0].id}.csv`)).text();
  console.log(csv);
  // mobile student view
  const phone = await mk(390, 780);
  await phone.goto(BASE + "/");
  await phone.screenshot({ path: OUT + "/12-phone-home.png" });
  console.log("ERRORS", JSON.stringify(errors.filter((e) => !/WebGL|GPU|swiftshader/i.test(e)), null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
