type LedgerKitAppIconProps = {
  size: number;
};

/** A simple, high-contrast ledger-and-wallet mark that stays legible at app-icon sizes. */
export function LedgerKitAppIcon({ size }: LedgerKitAppIconProps) {
  const cardWidth = Math.round(size * 0.66);
  const cardHeight = Math.round(size * 0.56);
  const corner = Math.round(size * 0.095);
  const inset = Math.round(size * 0.075);
  const lineHeight = Math.max(5, Math.round(size * 0.035));

  return (
    <div
      style={{
        width: size,
        height: size,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "linear-gradient(145deg, #2B3BA8 0%, #1C276E 55%, #16181D 100%)",
      }}
    >
      <div
        style={{
          width: cardWidth,
          height: cardHeight,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          borderRadius: corner,
          background: "#FFFFFF",
          boxShadow: `0 ${Math.round(size * 0.035)}px ${Math.round(size * 0.075)}px rgba(0, 0, 0, 0.28)`,
        }}
      >
        <div
          style={{
            height: Math.round(size * 0.125),
            display: "flex",
            alignItems: "center",
            paddingLeft: inset,
            background: "#A9EAD5",
          }}
        >
          <div
            style={{
              width: Math.round(size * 0.15),
              height: Math.round(size * 0.035),
              borderRadius: size,
              background: "#05815E",
            }}
          />
        </div>
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: Math.round(size * 0.045),
            padding: inset,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: Math.round(size * 0.04) }}>
            <div style={{ width: lineHeight, height: lineHeight, borderRadius: size, background: "#2B3BA8" }} />
            <div style={{ width: Math.round(size * 0.30), height: lineHeight, borderRadius: size, background: "#2B3BA8" }} />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: Math.round(size * 0.04) }}>
            <div style={{ width: lineHeight, height: lineHeight, borderRadius: size, background: "#8B90A0" }} />
            <div style={{ width: Math.round(size * 0.22), height: lineHeight, borderRadius: size, background: "#CCD1DB" }} />
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: Math.round(size * 0.04) }}>
            <div style={{ width: lineHeight, height: lineHeight, borderRadius: size, background: "#8B90A0" }} />
            <div style={{ width: Math.round(size * 0.35), height: lineHeight, borderRadius: size, background: "#CCD1DB" }} />
          </div>
        </div>
      </div>
    </div>
  );
}
