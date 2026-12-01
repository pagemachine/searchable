// Override Mustache tags since "{" and "}" are evaluated by Fluid
Mustache.tags = ['[[', ']]'];

class Searchable {
    constructor(formElement, options = {}) {
        this.settings = {
            input: "#term",
            result: "#searchable-results",
            morebutton: "#searchable-loadmore",
            noresults: "#searchable-noresults",
            template: document.querySelector("#searchable-result-template")?.innerHTML,
            delay: 400,
            minLength: 2,
            infiniteScroll: true,
            loadingClass: "searchable-loading", // Set on the form while a request is in flight
            callbacks: {
                searchSuccess: false, //Callback on xhr search success
                modifyResultList: false, //Callback after the results are fetched
                modifySingleResult: false //Callback before a single result is rendered. Takes one argument: "data" and should return it
            },
            ...options
        };

        this.form = formElement;
        this.lang = this.form?.dataset.lang;
        this.features = JSON.parse(this.form?.dataset.features || "{}");
        this.currentPage = 1;
        this.lastTerm = "";      // Term of the last *successfully rendered* search
        this.result = [];
        this.timer = null;
        this.template = "";
        this.loading = false;
        this.requestId = 0;      // Monotonic id, used to discard stale responses
        this.abortController = null;

        this.init();
    }

    init() {
        if (!this.form) return;

        this.template = this.settings.template;

        // Prevent form submit
        this.form.addEventListener('submit', (e) => e.preventDefault());

        // Setup more button
        const moreButton = document.querySelector(this.settings.morebutton);
        moreButton?.addEventListener('click', () => this.loadMore());

        // Setup search input
        const input = document.querySelector(this.settings.input);
        input?.addEventListener('input', () => this.scheduleSearch());
    }

    scheduleSearch() {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.callAjaxSearch(), this.settings.delay);
    }

    async callAjaxSearch() {
        const input = document.querySelector(this.settings.input);
        const term = (input?.value ?? "").trim();

        if (term.length < this.settings.minLength) {
            // Empty or too short - drop anything in flight and clear results
            this.cancelPending();
            this.clear();
            this.resetPage();
            this.lastTerm = "";
            this.updateUI();
        } else if (term !== this.lastTerm) {
            // Different term than last time - start a fresh search
            await this.search(term, 1);
        }
    }

    async loadMore() {
        if (this.loading || !this.lastTerm) return;
        await this.search(this.lastTerm, this.currentPage + 1);
    }

    /**
     * Invalidate any in-flight request: abort it and make sure its
     * response (should it arrive anyway) is ignored.
     */
    cancelPending() {
        this.requestId++;
        this.abortController?.abort();
        this.abortController = null;
        this.setLoading(false);
    }

    setLoading(state) {
        this.loading = state;
        this.form?.classList.toggle(this.settings.loadingClass, state);
        document.querySelector(this.settings.result)?.setAttribute('aria-busy', String(state));
    }

    clear() {
        const resultElement = document.querySelector(this.settings.result);
        if (resultElement) resultElement.innerHTML = '';

        const noResultsElement = document.querySelector(this.settings.noresults);
        if (noResultsElement) noResultsElement.style.display = 'none';

        this.result = [];
    }

    resetPage() {
        this.currentPage = 1;
    }

    async search(term, page) {
        // Supersede whatever is still running
        this.cancelPending();

        const controller = new AbortController();
        const requestId = this.requestId;
        this.abortController = controller;
        this.setLoading(true);

        try {
            const response = await fetch(
                '/?' + encodeNestedObject({
                    eID: 'searchable_search',
                    term: term,
                    options: {
                        page: page,
                        lang: this.lang,
                        features: this.features
                    }
                }).join('&'),
                {
                    method: 'GET',
                    headers: {
                        'Accept': 'application/json',
                    },
                    signal: controller.signal,
                }
            );

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            const data = await response.json();

            // A newer search/clear happened while we were waiting - discard
            if (requestId !== this.requestId) return;

            this.lastTerm = term;
            this.currentPage = page;

            if (typeof this.settings.callbacks.searchSuccess === "function") {
                this.settings.callbacks.searchSuccess({
                    term: term,
                    page: page,
                    lang: this.lang,
                    features: this.features,
                }, data, this);
            }

            // Replace the old results only now that the new ones are here
            if (page === 1 || !this.settings.infiniteScroll) {
                this.clear();
            }

            this.result = data;
            this.populate();
            this.updateUI();
        } catch (error) {
            // Aborting is expected when the user keeps typing
            if (error.name === 'AbortError') return;
            console.error('Search failed:', error);
        } finally {
            // Only the latest request may end the loading state
            if (requestId === this.requestId) {
                this.abortController = null;
                this.setLoading(false);
            }
        }
    }

    populate() {
        if (typeof this.settings.callbacks.modifyResultList === "function") {
            this.result = this.settings.callbacks.modifyResultList(this.result);
        }

        const resultElement = document.querySelector(this.settings.result);
        const noResultsElement = document.querySelector(this.settings.noresults);

        if (this.result && this.result.results.hits.hits.length > 0) {
            if (noResultsElement) {
              noResultsElement.style.display = 'none';
            }

            this.result.results.hits.hits.forEach(hit => {
                let data = hit;
                if (typeof this.settings.callbacks.modifySingleResult === "function") {
                    data = this.settings.callbacks.modifySingleResult(hit);
                }
                resultElement.insertAdjacentHTML('beforeend', this.renderResult(data));
            });
        } else if (noResultsElement && this.currentPage === 1) {
            noResultsElement.style.display = 'block';
        }
    }

    updateUI() {
        const moreButton = document.querySelector(this.settings.morebutton);
        if (moreButton) {
            if (this.result && this.result.totalPages > this.currentPage) {
                moreButton.style.display = 'block';
            } else {
                moreButton.style.display = 'none';
            }
        }
    }

    renderResult(data) {
        return Mustache.render(this.template, data);
    }
}

function encodeNestedObject(obj, prefix = '') {
  const params = [];

  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      const paramKey = prefix ? `${prefix}[${key}]` : key;

      if (typeof obj[key] === 'object' && obj[key] !== null) {
        params.push(...encodeNestedObject(obj[key], paramKey));
      } else {
        params.push(`${encodeURIComponent(paramKey)}=${encodeURIComponent(obj[key])}`);
      }
    }
  }

  return params;
}
