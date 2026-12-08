// mdBook 0.4 renders fold controls as anchors without native button semantics.
document.querySelectorAll('#sidebar .chapter-item > a.toggle').forEach((toggle) => {
    const chapter = toggle.parentElement;
    const label = chapter.querySelector('a[href]');
    const children = chapter.nextElementSibling?.querySelector('ol');
    if (!label || !children) return;

    const title = Array.from(label.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join('')
        .trim();
    children.id = 'chapter-children-' + label.getAttribute('href').replace(/[^a-z0-9-]/gi, '-');
    toggle.setAttribute('role', 'button');
    toggle.setAttribute('aria-label', 'Toggle ' + title);
    toggle.setAttribute('aria-controls', children.id);
    toggle.tabIndex = document.getElementById('sidebar').getAttribute('aria-hidden') === 'true' ? -1 : 0;

    const updateExpanded = () => {
        toggle.setAttribute('aria-expanded', String(chapter.classList.contains('expanded')));
    };
    updateExpanded();
    toggle.addEventListener('click', updateExpanded);
    toggle.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (!event.repeat) toggle.click();
        }
    });
});
