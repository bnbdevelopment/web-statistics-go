"use client";

import type { ReactNode } from "react";
import { ConfigProvider } from "antd";
import huHU from "antd/locale/hu_HU";

const theme = {
  token: {
    colorPrimary: "#0f4c81",
    colorInfo: "#0f4c81",
    colorInfoBg: "#f0f5fa",
    colorInfoBorder: "#b6cde0",
    colorSuccess: "#146343",
    colorSuccessBg: "#f2f8f5",
    colorSuccessBorder: "#b4d4c5",
    colorWarning: "#8a4f00",
    colorWarningBg: "#fff8eb",
    colorWarningBorder: "#e0c286",
    colorError: "#a61d24",
    colorErrorBg: "#fdf2f2",
    colorErrorBorder: "#e4b4b6",
    colorBgLayout: "#f6f5f1",
    colorBgContainer: "#ffffff",
    colorBorder: "#878275",
    colorBorderSecondary: "#e2e0d8",
    colorText: "#18202c",
    colorTextSecondary: "#4d5a6b",
    borderRadius: 6,
    borderRadiusLG: 8,
  },
  components: {
    Card: {
      headerBg: "#ffffff",
      paddingLG: 20,
    },
    Layout: {
      bodyBg: "#f6f5f1",
      footerBg: "#f6f5f1",
    },
  },
};

export default function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <ConfigProvider locale={huHU} theme={theme}>
      {children}
    </ConfigProvider>
  );
}
