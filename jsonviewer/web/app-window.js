/* Added by the desktop app's server only. While this connection is open the app stays running; closing the tab quits it. */
new EventSource('/api/window');
