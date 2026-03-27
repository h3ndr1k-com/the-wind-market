export function UpgradeBanner() {
  return (
    <section className="px-6 md:px-12 mb-12">
      <div className="bg-gradient-to-br from-surface-container-high to-surface-container rounded-3xl p-8 flex flex-col md:flex-row justify-between items-center gap-8 border border-outline-variant/30 shadow-sm">
        <div className="flex flex-col md:flex-row items-center gap-6">
          <div className="w-16 h-16 bg-primary/10 rounded-2xl flex items-center justify-center">
            <span className="material-symbols-outlined text-4xl text-primary">
              rocket_launch
            </span>
          </div>
          <div>
            <h3 className="text-2xl font-headline font-bold">
              Pro Member Upgrade
            </h3>
            <p className="text-on-surface-variant mt-1">
              Unlock precise LIDAR wind data and historical swell depth charts.
            </p>
          </div>
        </div>
        <button className="bg-primary text-on-primary font-bold px-8 py-4 rounded-xl hover:bg-primary-container transition-all flex items-center gap-2 whitespace-nowrap">
          Upgrade Now{" "}
          <span className="material-symbols-outlined text-sm">north_east</span>
        </button>
      </div>
    </section>
  );
}
