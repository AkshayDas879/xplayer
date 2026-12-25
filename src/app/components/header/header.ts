import { Component, signal } from '@angular/core';
import { NgIf } from '@angular/common';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [NgIf],
  templateUrl: './header.html',
  styleUrl: './header.css',
})
export class Header {
  isLightTheme = signal(false);

  constructor() {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('xplayer-theme') : null;
    this.isLightTheme.set(saved === 'light');
  }

  toggleTheme() {
    const next = !this.isLightTheme();
    this.isLightTheme.set(next);
    const theme = next ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('xplayer-theme', theme);
  }
}
