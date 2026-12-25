import { Component, OnInit, HostListener, ElementRef, inject, signal, computed } from '@angular/core';
import { NgFor, NgIf } from '@angular/common';
import { Router } from '@angular/router';
import { IptvService, Channel } from '../../services/iptv.service';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [NgFor, NgIf],
  templateUrl: './home.html',
  styleUrl: './home.css',
})
export class Home implements OnInit {
  readonly iptvService = inject(IptvService);
  private readonly router = inject(Router);
  private readonly el = inject(ElementRef);

  nameQuery = signal('');
  selectedGroup = signal('');
  selectedCountry = signal('');
  groupSearch = signal('');
  countrySearch = signal('');
  groupOpen = signal(false);
  countryOpen = signal(false);
  displayLimit = signal(120);

  groups = computed(() => {
    const set = new Set<string>();
    for (const ch of this.iptvService.channels()) {
      if (ch.group) set.add(ch.group);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  });

  private readonly regionNames =
    typeof Intl !== 'undefined' && Intl.DisplayNames
      ? new Intl.DisplayNames(['en'], { type: 'region' })
      : null;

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
    if (!q) return this.groups();
    return this.groups().filter((g) => g.toLowerCase().includes(q));
  });

  filteredCountries = computed(() => {
    const q = this.countrySearch().trim().toLowerCase();
    if (!q) return this.countries();
    return this.countries().filter(
      (c) =>
        this.getCountryName(c).toLowerCase().includes(q) ||
        c.toLowerCase().includes(q)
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

  featuredChannel = computed(() =>
    this.iptvService.selectedChannel() || this.filteredChannels()[0] || null
  );

  ngOnInit(): void {
    if (this.iptvService.channels().length === 0 && !this.iptvService.isLoading()) {
      this.iptvService.loadPlaylist();
    }
  }

  onNameInput(event: Event): void {
    this.nameQuery.set((event.target as HTMLInputElement).value);
    this.displayLimit.set(120);
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.el.nativeElement.contains(event.target)) {
      this.groupOpen.set(false);
      this.countryOpen.set(false);
    }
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
    this.displayLimit.set(120);
  }

  selectCountry(country: string): void {
    this.selectedCountry.set(country);
    this.countryOpen.set(false);
    this.countrySearch.set('');
    this.displayLimit.set(120);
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
    this.displayLimit.set(120);
  }

  loadMore(): void {
    this.displayLimit.update((n) => n + 120);
  }

  watchChannel(channel: Channel): void {
    this.iptvService.selectChannel(channel);
    this.router.navigate(['/player']);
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
}
