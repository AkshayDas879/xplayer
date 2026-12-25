import { Component, AfterViewInit, ViewChild, ElementRef, HostListener, OnDestroy, effect, inject, signal, computed } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import Hls from 'hls.js';
import { IptvService, Channel } from '../../services/iptv.service';

@Component({
  selector: 'app-player',
  standalone: true,
  imports: [NgFor, NgIf],
  templateUrl: './player.html',
  styleUrl: './player.css',
})
export class Player implements AfterViewInit, OnDestroy {
  @ViewChild('videoPlayer') videoElement!: ElementRef<HTMLVideoElement>;
  private hls?: Hls;

  readonly iptvService = inject(IptvService);
  private readonly el = inject(ElementRef);

  // Channel browser state (matches Home)
  nameQuery = signal('');
  selectedGroup = signal('');
  selectedCountry = signal('');
  groupSearch = signal('');
  countrySearch = signal('');
  groupOpen = signal(false);
  countryOpen = signal(false);
  displayLimit = signal(60);

  private readonly regionNames =
    typeof Intl !== 'undefined' && Intl.DisplayNames
      ? new Intl.DisplayNames(['en'], { type: 'region' })
      : null;

  groups = computed(() => {
    const set = new Set<string>();
    for (const ch of this.iptvService.channels()) {
      if (ch.group) set.add(ch.group);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  });

  countries = computed(() => {
    const set = new Set<string>();
    for (const ch of this.iptvService.channels()) {
      if (ch.country) set.add(ch.country);
    }
    return Array.from(set).sort((a, b) =>
      this.getCountryName(a).localeCompare(this.getCountryName(b))
    );
  });

  filteredGroups = computed(() => {
    const q = this.groupSearch().trim().toLowerCase();
    return q ? this.groups().filter((g) => g.toLowerCase().includes(q)) : this.groups();
  });

  filteredCountries = computed(() => {
    const q = this.countrySearch().trim().toLowerCase();
    if (!q) return this.countries();
    return this.countries().filter(
      (c) => this.getCountryName(c).toLowerCase().includes(q) || c.toLowerCase().includes(q)
    );
  });

  filteredChannels = computed(() => {
    const name = this.nameQuery().trim().toLowerCase();
    const group = this.selectedGroup();
    const country = this.selectedCountry();
    return this.iptvService.channels().filter((ch) => {
      if (name && !ch.name.toLowerCase().includes(name)) return false;
      if (group && ch.group !== group) return false;
      if (country && ch.country !== country) return false;
      return true;
    });
  });

  visibleChannels = computed(() =>
    this.filteredChannels().slice(0, this.displayLimit())
  );

  // Signal-based state — works outside Angular zone (HLS.js callbacks)
  isPlaying = signal(false);
  isMuted = signal(false);
  isLive = signal(true);
  currentTime = signal('00:00');
  duration = signal('00:00');
  progress = signal(0);
  isBuffering = signal(false);
  streamError = signal<string | null>(null);

  constructor() {
    effect(() => {
      const channel = this.iptvService.selectedChannel();
      if (channel && this.videoElement) {
        this.loadChannel(channel);
      }
    });
  }

  ngAfterViewInit() {
    if (this.iptvService.channels().length === 0 && !this.iptvService.isLoading()) {
      this.iptvService.loadPlaylist();
    }
    this.setupListeners();
    const current = this.iptvService.selectedChannel();
    if (current) {
      this.loadChannel(current);
    }
  }

  private getStreamUrl(url: string): string {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      return url;
    }
    return `/api/proxy?url=${encodeURIComponent(url)}`;
  }

  loadChannel(channel: Channel) {
    const video = this.videoElement.nativeElement;
    const streamUrl = this.getStreamUrl(channel.url);
    this.isBuffering.set(true);
    this.isPlaying.set(false);
    this.streamError.set(null);

    if (this.hls) {
      this.hls.destroy();
      this.hls = undefined;
    }

    if (Hls.isSupported()) {
      const useProxy = streamUrl.startsWith('/api/proxy');
      this.hls = new Hls({
        autoStartLoad: true,
        startLevel: -1,
        enableWorker: true,
        lowLatencyMode: true,
        xhrSetup: useProxy
          ? (xhr, url) => {
              if (!url.startsWith('/api/proxy') && !url.startsWith(`${window.location.origin}/api/proxy`)) {
                xhr.open('GET', this.getStreamUrl(url), true);
              }
            }
          : undefined,
      });
      this.hls.loadSource(streamUrl);
      this.hls.attachMedia(video);
      this.hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.play().then(() => {
          this.isPlaying.set(true);
          this.isBuffering.set(false);
        }).catch(() => {
          this.isBuffering.set(false);
        });
      });
      this.hls.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal) {
          console.error('[Player] HLS fatal error:', data);
          this.isBuffering.set(false);
          this.streamError.set('Stream unavailable or offline. Try selecting another channel.');
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = streamUrl;
      video.play().catch(() => {
        this.isBuffering.set(false);
        this.streamError.set('Stream unavailable or offline. Try selecting another channel.');
      });
    }
  }

  private setupListeners() {
    const video = this.videoElement.nativeElement;

    video.addEventListener('play', () => this.isPlaying.set(true));
    video.addEventListener('pause', () => this.isPlaying.set(false));
    video.addEventListener('volumechange', () => this.isMuted.set(video.muted));
    video.addEventListener('waiting', () => this.isBuffering.set(true));
    video.addEventListener('playing', () => this.isBuffering.set(false));

    video.addEventListener('timeupdate', () => {
      this.currentTime.set(this.formatTime(video.currentTime));
      this.progress.set(video.duration ? (video.currentTime / video.duration) * 100 : 0);
    });

    video.addEventListener('loadedmetadata', () => {
      if (isFinite(video.duration) && video.duration > 0) {
        this.duration.set(this.formatTime(video.duration));
        this.isLive.set(false);
      } else {
        this.isLive.set(true);
        this.duration.set('LIVE');
      }
    });
  }

  togglePlay() {
    const video = this.videoElement.nativeElement;
    video.paused ? video.play() : video.pause();
  }

  toggleMute() {
    const video = this.videoElement.nativeElement;
    video.muted = !video.muted;
  }

  async toggleFullscreen() {
    const video = this.videoElement.nativeElement as HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
      webkitExitFullscreen?: () => void;
    };
    const wrap = video.closest('.player-wrap') as (HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    }) | null;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };

    const isFullscreen = !!(document.fullscreenElement || doc.webkitFullscreenElement);

    if (!isFullscreen) {
      try {
        if (wrap?.requestFullscreen) {
          await wrap.requestFullscreen();
        } else if (wrap?.webkitRequestFullscreen) {
          await wrap.webkitRequestFullscreen();
        } else if (video.webkitEnterFullscreen) {
          video.webkitEnterFullscreen();
        }
        await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })
          ?.lock?.('landscape')
          ?.catch(() => {});
      } catch {
        if (video.webkitEnterFullscreen) {
          video.webkitEnterFullscreen();
        }
      }
    } else {
      try {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
        (screen.orientation as ScreenOrientation & { unlock?: () => void })?.unlock?.();
      } catch {
        // Ignore exit errors
      }
    }
  }

  seek(event: MouseEvent) {
    const video = this.videoElement.nativeElement;
    if (!isFinite(video.duration)) return;
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const pos = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    video.currentTime = pos * video.duration;
  }

  private formatTime(time: number): string {
    if (!isFinite(time)) return '00:00';
    const h = Math.floor(time / 3600);
    const m = Math.floor((time % 3600) / 60);
    const s = Math.floor(time % 60);
    return h > 0
      ? `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
      : `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.el.nativeElement.contains(event.target)) {
      this.groupOpen.set(false);
      this.countryOpen.set(false);
    }
  }

  onNameInput(event: Event): void {
    this.nameQuery.set((event.target as HTMLInputElement).value);
    this.displayLimit.set(60);
  }

  toggleGroupDropdown(event: MouseEvent): void {
    event.stopPropagation();
    this.countryOpen.set(false);
    this.groupOpen.update((v) => !v);
  }

  toggleCountryDropdown(event: MouseEvent): void {
    event.stopPropagation();
    this.groupOpen.set(false);
    this.countryOpen.update((v) => !v);
  }

  selectGroup(group: string): void {
    this.selectedGroup.set(group);
    this.groupOpen.set(false);
    this.groupSearch.set('');
    this.displayLimit.set(60);
  }

  selectCountry(country: string): void {
    this.selectedCountry.set(country);
    this.countryOpen.set(false);
    this.countrySearch.set('');
    this.displayLimit.set(60);
  }

  onGroupSearch(event: Event): void {
    this.groupSearch.set((event.target as HTMLInputElement).value);
  }

  onCountrySearch(event: Event): void {
    this.countrySearch.set((event.target as HTMLInputElement).value);
  }

  clearFilters(): void {
    this.nameQuery.set('');
    this.selectedGroup.set('');
    this.selectedCountry.set('');
    this.groupSearch.set('');
    this.countrySearch.set('');
    this.groupOpen.set(false);
    this.countryOpen.set(false);
    this.displayLimit.set(60);
  }

  loadMore(): void {
    this.displayLimit.update((n) => n + 60);
  }

  selectFromGrid(channel: Channel): void {
    this.iptvService.selectChannel(channel);
    this.videoElement?.nativeElement?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  getCountryName(countryCode: string): string {
    if (!countryCode) return '';
    const code = countryCode.toUpperCase() === 'UK' ? 'GB' : countryCode.toUpperCase();
    try {
      return this.regionNames?.of(code) || countryCode;
    } catch {
      return countryCode;
    }
  }

  getFlagEmoji(countryCode: string): string {
    if (!countryCode || countryCode.length !== 2) return '';
    const offset = 127397;
    return Array.from(countryCode.toUpperCase())
      .map((c) => String.fromCodePoint(c.charCodeAt(0) + offset))
      .join('');
  }

  onLogoError(event: Event): void {
    (event.target as HTMLImageElement).style.display = 'none';
  }

  trackByUrl(_: number, ch: Channel): string {
    return ch.url;
  }

  ngOnDestroy() {
    this.hls?.destroy();
  }
}
