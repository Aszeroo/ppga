'use client'

import Link from 'next/link'

/**
 * Thai error boundary for every route under the locale layout. A failed RSC
 * navigation or render lands here with the learner's navigation intact; the
 * alert names the failure, the retry button calls the boundary's recover
 * function, and the home/course links always give a way out.
 */
export default function LocaleError({
  error,
  reset,
  retry,
}: {
  error: Error & { digest?: string }
  reset?: () => void
  retry?: () => void
}) {
  const recover = retry ?? reset
  return (
    <section className="ppg-page-wrap" aria-label="เกิดข้อผิดพลาด" data-ppg-error="locale">
      <div role="alert">
        <header className="ppg-chapter-head">
          <h1 className="ppg-heading ppg-heading-text">เกิดข้อผิดพลาดในการแสดงหน้านี้</h1>
        </header>
        <p className="ppg-card-text">ระบบไม่สามารถแสดงเนื้อหาส่วนนี้ได้ กรุณาลองอีกครั้ง</p>
        {error?.digest ? <p className="ppg-card-text">รหัสอ้างอิง: {error.digest}</p> : null}
      </div>
      {recover
        ? (
          <p>
            <button type="button" className="ppg-cta" onClick={() => recover()}>
              ลองอีกครั้ง
            </button>
          </p>
        )
        : null}
      <p>
        <Link className="ppg-link" href="/" prefetch={false}>กลับหน้าแรก</Link>
      </p>
      <p>
        <Link className="ppg-link" href="/course" prefetch={false}>กลับไปที่แผนที่หลักสูตร</Link>
      </p>
    </section>
  )
}
