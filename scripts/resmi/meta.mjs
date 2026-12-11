// DateRange toplama istatistikleri Monthly doğrulama dilimiyle değiştirilmez.
// Kök sayaçlar son DateRange çalışmasını, monthlyDogrulama kendi çalışmasını anlatır.
export function metaOlustur(eski, yeni) {
  const ozet = ({ guncelleme, guncellenenIlce, durum, dilim, sozlesme2, resmiIstek, uyusmazlik }) =>
    ({ guncelleme, guncellenenIlce, durum, dilim, sozlesme2, resmiIstek, ...(uyusmazlik ? { uyusmazlik } : {}) });
  if (yeni.uc === "DateRange") {
    return { ...yeni, dateRange: ozet(yeni), ...(eski?.monthlyDogrulama ? { monthlyDogrulama: eski.monthlyDogrulama } : {}) };
  }
  if (yeni.uc !== "Monthly") return yeni;
  const dateRange = eski?.dateRange ?? (eski?.uc === "DateRange" ? ozet(eski) : null);
  return {
    ...yeni,
    ...(dateRange ? { dateRange, guncellenenIlce: dateRange.guncellenenIlce, durum: dateRange.durum } : {}),
    monthlyDogrulama: ozet(yeni),
  };
}
