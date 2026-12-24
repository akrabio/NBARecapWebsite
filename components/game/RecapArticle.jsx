"use client";

import React from "react";
import { getReadingMinutes } from "@/lib/recap";
import RecapBody from "./RecapBody";

export default function RecapArticle({ game, recap, media, impactHighlights }) {
  return (
    <article className="max-w-[680px]">
      {game.headline && (
        <h2 className="mt-[18px] mb-2 text-[clamp(23px,5.2vw,30px)] leading-tight font-bold text-balance">
          {game.headline}
        </h2>
      )}
      {game.one_liner && <p className="mb-1.5 text-[17px] leading-relaxed text-body">{game.one_liner}</p>}
      {/* Stats-only games have no article */}
      {game.content && (
        <div className="mb-3.5 text-xs text-faint">{getReadingMinutes(game.content)} דק׳ קריאה</div>
      )}
      <RecapBody game={game} recap={recap} media={media} />
      {impactHighlights}
    </article>
  );
}
