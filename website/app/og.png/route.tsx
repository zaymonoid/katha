import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

export const dynamic = "force-static";

const font = (file: string) => readFile(path.join(process.cwd(), "assets", file));

const teal = "#66cbd1";
const marigold = "#f2b440";
const word = 230;

/** The preview image for links to the site: the landing page's bar, with one toast hanging from it. */
export async function GET() {
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        width: "100%",
        height: "100%",
        padding: "72px 0 72px 80px",
        background: "#0c1719",
        color: "#dfeae9",
        fontFamily: "Anek Latin",
      }}
    >
      <div style={{ display: "flex", position: "relative", height: 250 }}>
        <div
          style={{
            display: "flex",
            color: teal,
            fontFamily: "Anek Katha",
            fontSize: word,
            lineHeight: 1,
          }}
        >
          कथा
        </div>
        <div
          style={{
            display: "flex",
            position: "relative",
            flex: 1,
            marginTop: word * 0.021,
            marginLeft: word * -0.04,
            borderTop: `${word * 0.096}px solid ${teal}`,
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              position: "absolute",
              left: 70,
              width: 330,
              height: 150,
              padding: "56px 0 0 18px",
              borderLeft: `6px solid ${marigold}`,
              borderRight: `6px solid ${marigold}`,
              borderBottom: `6px solid ${teal}`,
              fontSize: 30,
            }}
          >
            The crow is thirsty.
            <span style={{ color: "#9ab0b2", fontSize: 24 }}>toast/show</span>
          </div>
          <div
            style={{
              display: "flex",
              position: "absolute",
              top: 93,
              left: 418,
              color: "#9ab0b2",
              fontSize: 24,
            }}
          >
            toast/clear
          </div>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: 76, lineHeight: 1.08 }}>katha</div>
        <div style={{ marginTop: 14, fontSize: 40, color: "#9ab0b2" }}>
          State management for TypeScript, built on Effect
        </div>
      </div>
    </div>,
    {
      width: 1200,
      height: 630,
      fonts: [
        { name: "Anek Latin", data: await font("anek-latin-650.ttf"), weight: 600 },
        { name: "Anek Katha", data: await font("anek-katha-600.ttf"), weight: 600 },
      ],
    },
  );
}
