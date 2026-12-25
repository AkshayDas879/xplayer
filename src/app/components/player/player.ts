import { Component, AfterViewInit, ViewChild, ElementRef, OnDestroy, effect, inject, signal } from '@angular/core';
import { NgIf } from '@angular/common';
import Hls from 'hls.js';
import { IptvService, Channel } from '../../services/iptv.service';

@Component({
  selector: 'app-player',
  standalone: true,
  imports: [NgIf],
  templateUrl: './player.html',
  styleUrl: './player.css',
})
export class Player implements AfterViewInit, OnDestroy {
  @ViewChild('videoPlayer') videoElement!: ElementRef<HTMLVideoElement>;
  private hls?: Hls;

  readonly iptvService = inject(IptvService);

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

  ngOnDestroy() {
    this.hls?.destroy();
  }
}
