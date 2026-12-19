export function OverviewSkeleton() {
  return (
    <div
      aria-label="Özet yükleniyor"
      aria-busy="true"
      className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8"
    >
      {/* Left column skeleton: date selector + ring + macros */}
      <div className="lg:col-span-5 flex flex-col gap-6">
        <div className="h-[52px] rounded-[16px] skeleton-block" />
        <div className="flex flex-col items-center py-4">
          <div className="w-[232px] h-[232px] rounded-full skeleton-block" />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div className="h-[76px] rounded-[16px] skeleton-block" />
          <div className="h-[76px] rounded-[16px] skeleton-block" />
          <div className="h-[76px] rounded-[16px] skeleton-block" />
        </div>
      </div>

      {/* Right column skeleton: budget + coach + meals */}
      <div className="lg:col-span-7 flex flex-col gap-6">
        <div className="h-[156px] rounded-[20px] skeleton-block" />
        <div className="h-[92px] rounded-[20px] skeleton-block" />
        <div className="h-[240px] rounded-[20px] skeleton-block" />
      </div>
    </div>
  );
}
