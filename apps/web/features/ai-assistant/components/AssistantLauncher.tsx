"use client";

import { useState } from "react";
import { Bell, Bot, ChartNoAxesCombined } from "lucide-react";
import styles from "./assistant-launcher.module.css";

export function AssistantLauncher({ open, chatId, generalUnread, weeklyUnread, loading = false, animateInitialClick = false, onToggle, onShowWeekly }: {
  open: boolean;
  chatId?: string;
  generalUnread: number;
  weeklyUnread: boolean;
  loading?: boolean;
  animateInitialClick?: boolean;
  onToggle: () => void;
  onShowWeekly: () => void;
}) {
  const [feedback, setFeedback] = useState(animateInitialClick ? 1 : 0);

  return <div role="group" className={styles.launcher} aria-label="Pak Teladan dan aktivitas belum dibaca">
    <div className={styles.badges}>
      {generalUnread > 0 && <span role="img" aria-label={`${generalUnread} notifikasi belum dibaca`} className={styles.general}>
        <Bell size={15} aria-hidden="true" /><span aria-hidden="true">{generalUnread > 99 ? "99+" : generalUnread}</span>
      </span>}
      {weeklyUnread && <button type="button" aria-label="Buka ringkasan keuangan, 1 belum dibaca" aria-controls={chatId}
        className={`floating-ai-button ${styles.weekly}`} onClick={onShowWeekly} disabled={loading}>
        <ChartNoAxesCombined size={15} aria-hidden="true" /><span aria-hidden="true">1</span>
      </button>}
    </div>
    <button type="button" className={`floating-ai-button ${styles.orb}`} aria-expanded={open} aria-controls={chatId}
      aria-busy={loading || undefined} disabled={loading}
      aria-label={loading ? "Memuat asisten AI" : open ? "Tutup asisten AI" : "Buka asisten AI"} onClick={() => {
        setFeedback((current) => current + 1);
        onToggle();
      }}>
      <span key={feedback} className={`${styles.orbArtwork} ${feedback > 0 ? styles.press : styles.idle}`} aria-hidden="true"
        onAnimationEnd={(event) => { if (event.target === event.currentTarget && feedback > 0) setFeedback(0); }}>
        <Bot size={19} strokeWidth={1.8} />
      </span>
    </button>
  </div>;
}
