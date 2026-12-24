// Preload for one test: a Chrome that shuts, but whose end is never told.
import { chromium } from "playwright-core";

const launch = chromium.launch.bind(chromium);
chromium.launch = async (options) => {
  const browser = await launch(options);
  const close = browser.close.bind(browser);
  browser.close = async () => {
    await close();
    setInterval(() => {}, 1000);
    await new Promise(() => {});
  };
  return browser;
};
