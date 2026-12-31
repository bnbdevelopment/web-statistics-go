"use client";
import { Layout } from "antd";

const { Footer: AntFooter } = Layout;

export default function Footer() {
  return (
    <AntFooter
      style={{
        textAlign: "center",
        borderTop: "1px solid #e2e0d8",
        color: "#4d5a6b",
        fontSize: 13,
        padding: "16px 24px",
      }}
    >
      bnbdevelopment ©{new Date().getFullYear()}
    </AntFooter>
  );
}
