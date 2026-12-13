// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import * as configModule from "./config";
import { I18nProvider, useTranslation } from "./I18nProvider";

function TranslationProbe() {
  const { language, isRtl, setLanguage, t } = useTranslation();
  return React.createElement(
    "div",
    null,
    React.createElement("span", { "data-testid": "lang" }, language),
    React.createElement("span", { "data-testid": "rtl" }, String(isRtl)),
    React.createElement(
      "span",
      { "data-testid": "label" },
      t("cableSchedule.buildingLoads", "Building Loads")
    ),
    React.createElement(
      "button",
      { type: "button", onClick: () => setLanguage("ar") },
      "Switch AR"
    )
  );
}

describe("i18n lazy locale loading", () => {
  beforeEach(() => {
    const store: Record<string, string> = {};
    const storageMock = {
      getItem: (k: string) => (k in store ? store[k] : null),
      setItem: (k: string, v: string) => {
        store[k] = String(v);
      },
      removeItem: (k: string) => {
        delete store[k];
      },
      clear: () => {
        for (const k of Object.keys(store)) delete store[k];
      },
      key: (i: number) => Object.keys(store)[i] ?? null,
      get length() {
        return Object.keys(store).length;
      },
    };
    vi.stubGlobal("localStorage", storageMock);
    Object.defineProperty(window, "localStorage", {
      value: storageMock,
      writable: true,
      configurable: true,
    });
    document.documentElement.dir = "ltr";
    document.documentElement.lang = "en";
    document.body.classList.remove("rtl-arabic");
  });

  it("does not statically import ar, de, or it locale bundles in config.ts", () => {
    const source = fs.readFileSync(path.resolve(__dirname, "config.ts"), "utf8");
    expect(source).not.toMatch(/^import\s+.*from\s+["']\.\/locales\/(?:ar|de|it)\.json["']/m);
    expect(source).toMatch(/^import\s+.*from\s+["']\.\/locales\/en\.json["']/m);
  });

  it("initializes with only English resource bundle loaded", () => {
    const i18n = configModule.default;
    expect(i18n.hasResourceBundle("en", "common")).toBe(true);
    expect(i18n.hasResourceBundle("ar", "common")).toBe(false);
    expect(i18n.hasResourceBundle("de", "common")).toBe(false);
    expect(i18n.hasResourceBundle("it", "common")).toBe(false);
  });

  it("dynamically loads ar, de, and it locales via loadLocale()", async () => {
    const loadLocale = (configModule as { loadLocale?: (lang: string) => Promise<void> }).loadLocale;
    expect(typeof loadLocale).toBe("function");

    await loadLocale!("ar");
    await loadLocale!("de");
    await loadLocale!("it");

    const i18n = configModule.default;
    expect(i18n.hasResourceBundle("ar", "common")).toBe(true);
    expect(i18n.hasResourceBundle("de", "common")).toBe(true);
    expect(i18n.hasResourceBundle("it", "common")).toBe(true);
    expect(i18n.t("cableSchedule.buildingLoads", { lng: "ar" })).not.toBe("Building Loads");
    expect(i18n.t("cableSchedule.buildingLoads", { lng: "de" })).not.toBe("Building Loads");
    expect(i18n.t("cableSchedule.buildingLoads", { lng: "it" })).not.toBe("Building Loads");
  });

  it("switches language in I18nProvider, loads bundle asynchronously, and updates RTL attributes", async () => {
    render(
      React.createElement(
        I18nProvider,
        null,
        React.createElement(TranslationProbe)
      )
    );

    expect(screen.getByTestId("lang").textContent).toBe("en");
    expect(screen.getByTestId("label").textContent).toBe("Building Loads");

    fireEvent.click(screen.getByText("Switch AR"));

    await waitFor(() => {
      expect(screen.getByTestId("lang").textContent).toBe("ar");
      expect(screen.getByTestId("rtl").textContent).toBe("true");
      expect(screen.getByTestId("label").textContent).not.toBe("Building Loads");
    });

    expect(document.documentElement.dir).toBe("rtl");
    expect(document.documentElement.lang).toBe("ar");
    expect(document.body.classList.contains("rtl-arabic")).toBe(true);
  });
});
