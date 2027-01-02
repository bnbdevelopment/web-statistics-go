"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ConfigProvider, theme as antdTheme } from "antd";
import huHU from "antd/locale/hu_HU";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

interface ThemeContextValue {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (pref: ThemePreference) => void;
  cycleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  preference: "system",
  resolved: "light",
  setPreference: () => {},
  cycleTheme: () => {},
});

export function useThemeMode() {
  return useContext(ThemeContext);
}

const THEME_STORAGE_KEY = "webstats-theme";

const lightTokens = {
  colorPrimary: "#22207F",
  colorInfo: "#22207F",
  colorInfoBg: "#F4F4F5",
  colorInfoBorder: "#D4D4D8",
  colorSuccess: "#0E7047",
  colorSuccessBg: "#EFFAF4",
  colorSuccessBorder: "#A3D9BF",
  colorWarning: "#9A5500",
  colorWarningBg: "#FFF7E8",
  colorWarningBorder: "#E5C27A",
  colorError: "#B4232C",
  colorErrorBg: "#FDF2F2",
  colorErrorBorder: "#E6B2B5",
  colorBgLayout: "#FCFCFC",
  colorBgContainer: "#FFFFFF",
  colorBgElevated: "#FFFFFF",
  colorBorder: "#D4D4D8",
  colorBorderSecondary: "#E4E4E7",
  colorText: "#18181B",
  colorTextSecondary: "#52525B",
  fontFamily: "var(--font-sans), system-ui, -apple-system, sans-serif",
  borderRadius: 8,
  borderRadiusLG: 12,
};

const darkTokens = {
  colorPrimary: "#B88CFF",
  colorInfo: "#8E9BFF",
  colorInfoBg: "#161618",
  colorInfoBorder: "#27272C",
  colorSuccess: "#4ADEA0",
  colorSuccessBg: "#0F1E18",
  colorSuccessBorder: "#1E4D3A",
  colorWarning: "#F5B841",
  colorWarningBg: "#211A0E",
  colorWarningBorder: "#5A441A",
  colorError: "#F87171",
  colorErrorBg: "#261315",
  colorErrorBorder: "#5C272B",
  colorBgLayout: "#161619",
  colorBgContainer: "#1A1A1E",
  colorBgElevated: "#202025",
  colorBorder: "#404047",
  colorBorderSecondary: "#313136",
  colorText: "#F5F5F5",
  colorTextSecondary: "#ACACB7",
  fontFamily: "var(--font-sans), system-ui, -apple-system, sans-serif",
  borderRadius: 8,
  borderRadiusLG: 12,
};

export default function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>("system");
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>("light");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "light" || saved === "dark" || saved === "system") {
        setPreferenceState(saved);
      }
    } catch {
      // Ignore storage errors.
    }
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemTheme(media.matches ? "dark" : "light");
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const resolved: ResolvedTheme = preference === "system" ? systemTheme : preference;

  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
  }, [resolved]);

  const setPreference = (pref: ThemePreference) => {
    setPreferenceState(pref);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, pref);
    } catch {
      // Ignore storage errors.
    }
  };

  const cycleTheme = () => {
    const next: ThemePreference =
      preference === "system" ? "dark" : preference === "dark" ? "light" : "system";
    setPreference(next);
  };

  const antdConfig = useMemo(() => ({
    algorithm: resolved === "dark" ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
    token: resolved === "dark" ? darkTokens : lightTokens,
    components: {
      Card: {
        headerBg: "transparent",
        paddingLG: 20,
      },
      Layout: {
        bodyBg: "var(--canvas)",
        footerBg: "var(--canvas)",
      },
      Table: {
        headerBg: "var(--surface-subtle)",
        headerColor: "var(--text-secondary)",
      },
    },
  }), [resolved]);

  return (
    <ThemeContext.Provider value={{ preference, resolved, setPreference, cycleTheme }}>
      <ConfigProvider locale={huHU} theme={antdConfig}>
        {children}
      </ConfigProvider>
    </ThemeContext.Provider>
  );
}
