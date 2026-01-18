const {connect } = require ("puppeteer-real-browser");
const fs = require("fs");

class WorkingUpworkScraper_NoCookie {
    constructor() {
        this.browser = null;
        this.page = null;
    }

    normalizeUrl(rawUrl) {
        if (!rawUrl || typeof rawUrl !== "string") return rawUrl;
        const trimmed = rawUrl.trim();
        if (/^https?:\/\//i.test(trimmed)) return trimmed;
        return `https://${trimmed}`;
    }

    async init(cookieData = null) {
        console.log("Intializing browser....");
        try{
            const {browser, page} = await connect({
                headless: false, 
                args: [
                    "--no-sandbox", 
                    "--disable-setuid-sandbox", 
                    "--disable-dev-shm-usage", 
                    "--disable-gpu",
                ],
                fingerprint: true,
                turnstile: true,
                connectOption: {
                    defaultViewport: null,
                },
            });
            this.browser = browser;
            this.page = page;
            if (cookieData && Array.isArray(cookieData) && cookieData.length > 0){
                console.log("Attemping to load provided cookies....");
                try{
                    await this.page.setCookie(...cookieData);
                    console.log("Cookies loaded successfully");

                }
                catch (error){
                    console.error("Failed to load or set cookies: ", error.message);

                }
            }
            await this.page.setUserAgent(
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) chrome/"
);


            console.log("Browser intialized");
            return true;
        } catch(error){
            console.error("Failed to intialize browser", error.message);
            return false;
        }
    }

    //Navigate to upwork function
    async navigateToUpwork(targetUrl) {
        const normalizedUrl = this.normalizeUrl(targetUrl);
        console.log(`Navigating to ${normalizedUrl}......`);
        try {
            await this.page.goto(normalizedUrl, {
                waitUntil: "networkidle0",
                timeout: 60000,
            });
            const passed = await this.waitForCloudflareComplete();
            if (!passed) {
                return false;
            }
            await this.delay(3000, 5000);
            console.log("Successfully reached the target page");
            return true;
        } catch (error) {
            console.error("Navigation failed", error.message);
            return false;
        }
    }


    //Delay function
    async delay(min =2000, max =4000){
        const delay = Math.random() * (max-min) + min;
        console.log(`Waiting ${Math.round(delay / 1000)}s...`);
        await new Promise((resolve) => setTimeout(resolve, delay));
    }

    async waitForCloudflareComplete () {
        console.log("Waiting for Cloudfare to complete...");
        let attemps = 0;
        const maxAttemps = 20;
        while (attemps < maxAttemps) {
            attemps++;
            const title = await this.page.title();
            const url = this.page.url();
            const content = await this.page.content();
            const isCloudflare =
                url.includes("/cdn-cgi/") ||
                title.toLowerCase().includes("just a moment") ||
                title.toLowerCase().includes("cloudflare") ||
                content.toLowerCase().includes("cloudflare ray id") ||
                content.toLowerCase().includes("cf-browser-verification");
            console.log(`Attempt ${attemps}/${maxAttemps} - ${title}`);
            if (url.includes("upwork.com") && !isCloudflare) {
                console.log("cloudflare completely bypassed!");
                return true;
            }
            await this.delay(5000, 8000);

        }
        console.log("Cloudflare still blocking after max attempts.");
        return false;
    }

    //Find job elements function
    async findJobElements() {
        console.log("Looking for job elements...");
        const selectors = [
            '[data-test="job-tile"]',
            'article[data-test="job-tile"]',
            'section[data-test="job-tile"]',
            '[data-test="job-tile-list"] [data-test="job-tile"]',
            'article[data-test="JobTitle"]',
            ".Job-title",
            ".air3-card.job-title",
            'a[href*="/jobs/"]',
        ];
        for (const selector of selectors){
            try{
                await this.page.waitForSelector(selector, {timeout: 1000});
                const elements = await this.page.$$(selector);
                if (elements.length > 0) {
                    console.log(`Found ${elements.length} elements with: ${selector}`);
                    return { elements, selector};
                }
            } catch(error){
                console.log(` Selector failed: ${selector}`);
            }
        }
        console.log("No job elements found.");
        try {
            const debugUrl = this.page.url();
            const debugTitle = await this.page.title();
            console.log(`Debug url: ${debugUrl}`);
            console.log(`Debug title: ${debugTitle}`);
            await this.safeScreenshot("debug_no_jobs.png");
            const html = await this.page.content();
            fs.writeFileSync("debug_no_jobs.html", html, "utf8");
        } catch (error) {
            console.log(`Screenshot skipped: ${error.message}`);
        }
        return {elements: [], selector: "none"};

    }

    //scraping jobs function
    async scrapeJobs(maxJobs = 20){
        console.log("Starting job scraping....");
        const jobs = [];
        let selector = "none";
        try {
            const result = await this.findJobElements();
            const jobElements = result.elements;
            selector = result.selector;
            if (jobElements.length === 0){
                console.log("No job elements found to scrape");
                return jobs;
            }

            const maxJobsToProcess = Math.min(jobElements.length, maxJobs);
            for (let i = 0; i < maxJobsToProcess; i++){
                try {
                    const jobData= await jobElements[i].evaluate((element) => {
                        const getText = (root, selector) =>
                            root.querySelector(selector)?.textContent.trim() || null;

                        const isLink = element.tagName === "A";
                        const container =
                            element.closest('[data-test="job-tile"]') ||
                            element.closest("article") ||
                            element.closest("section") ||
                            element;

                        const href = element.href || element.getAttribute("href") || null;
                        const job_id =
                            element.getAttribute("data-ev-job-uid") ||
                            (href && href.match(/\/jobs\/~([A-Za-z0-9]+)/)?.[1]) ||
                            null;

                        //Title and url
                        const titleLink =
                            element.querySelector(
                                'a[href*="/jobs/"], [data-test="job-title-title-link"]'
                            ) ||
                            container.querySelector(
                                'a[href*="/jobs/"], [data-test="job-title-title-link"]'
                            ) ||
                            (isLink ? element : null);

                        const title = titleLink?.textContent.trim() || "No title";
                        const url = titleLink?.href || href || "No URL";

                        //Full Description 
                        const description  = 
                        getText(
                            container,
                            '[data-test="UpCLineClamp JobDescription"] p, .air3-Line-clamp p'
                        ) ||
                        getText(
                            container,
                            '[data-test="job-description-text"], [data-test="job-description"]'
                        ) ||
                        "No descrption";

                        //Budget, Experience, and posted time
                        let budget = "Not specified";
                        let experienceLevel = "Not specfied";
                        const jobInfoItems = container.querySelectorAll(
                            '[data-test="JobInfo"] li, .job-title-info-list li, [data-test="job-type"], [data-test="job-budget"], [data-test="job-experience-level"]'
                        );
                        jobInfoItems.forEach((item) => {
                            const text = item.textContent.trim();
                            if(text.includes("Hourly") || text.includes("Fixed-price"))
                                budget = text;
                            if (
                                text.includes("Entry") ||
                                text.includes ("Intermediate") ||
                                text.includes("Expert")
                            )
                                experienceLevel = text;
                        });

                        const posted = 
                        getText(
                            container,
                            '[data-test="job-published-date"] small, small.text-light, [data-test="job-published-date"]'
                        )
                            ?.replace("Posted", "")
                            .trim() || "unknown";

                            //skills
                            const skills = Array.from (
                                    container.querySelectorAll(
                                        '[data-test="token"] span, .air3-token span'
                                    )
                                ).map((el) => el.textContent.trim());

                                //Client Info
                                const paymentVerified = getText(
                                    container,
                                    '[data-test="payment-verification-badge"]'
                                )?.includes("Payment verified")
                                ? "Verified"
                                : "Unverified";
                                
                                const rating = getText(container, ".air3-rating-value-text")
                                ? `${getText(container, ".air3-rating-value-text")} stars`
                                : "No rating";

                                const totalSpent = getText(container, '[data-test="total-spent"] strong')
                                ? `${getText(container, '[data-test="total-spent"] strong')} spent`
                                : "No spend";
                                const location = getText(container, '[data-test="location"]') || "No location";
                                const clientInfo = `${paymentVerified} | ${rating} | ${totalSpent} | ${location}`;

                                //Return the complete object
                                return{
                                    job_id,
                                    title,
                                    description,
                                    budget, 
                                    experienceLevel, 
                                    posted,
                                    skills,
                                    clientInfo,
                                    url,
                                };
                            
                    });


                    if (jobData && jobData.title !== "No title" ) {
                        jobs.push({
                            id: jobs.length +1,
                            ...jobData,
                            scrapedAt: new Date().toISOString(),
                        });
                        console.log(
                            `Job ${jobs.length}: [${
                                jobData.job_id
                            }] ${jobData.title.substring(0, 40)}...`
                        );
                    }
                    else{
                        console.log(`Skipped job ${i+1} - no valid data found`);
                    }
                    await this.delay(200, 500);
                } catch (error) {
                    console.log(`Error processing job ${i+1}:`, error.message);

                }
            }
        } catch (error) {
            console.error("Scraping error:", error.message);
        }
        if (jobs.length === 0) {
            try {
                await this.safeScreenshot("debug_no_jobs.png");
                const html = await this.page.content();
                fs.writeFileSync("debug_no_jobs.html", html, "utf8");
                console.log("Saved debug_no_jobs.html for inspection.");
                console.log(`Last selector used: ${selector}`);
            } catch (error) {
                console.log(`Debug dump skipped: ${error.message}`);
            }
        }
        return jobs;
    }

    async scrapeJobDetails() {
        console.log("Starting job detail scraping....");
        try {
            const detailSelectors = [
                'h1[data-test="job-title"]',
                'h1[data-test="job-title-text"]',
                "h1",
            ];
            let foundSelector = null;
            for (const selector of detailSelectors) {
                try {
                    await this.page.waitForSelector(selector, {timeout: 10000});
                    foundSelector = selector;
                    break;
                } catch (error) {
                    // try next selector
                }
            }
            if (!foundSelector) {
                throw new Error("Job detail title not found");
            }
            const detail = await this.page.evaluate(() => {
                const getText = (selector) =>
                    document.querySelector(selector)?.textContent.trim() || null;

                const url = window.location.href || null;
                const jobIdMatch = url?.match(/\/jobs\/~([A-Za-z0-9]+)/);
                const job_id = jobIdMatch ? jobIdMatch[1] : null;

                const title =
                    getText('h1[data-test="job-title"]') ||
                    getText('h1[data-test="job-title-text"]') ||
                    getText("h1") ||
                    "No title";

                const description =
                    getText('[data-test="job-description-text"]') ||
                    getText('[data-test="job-description"]') ||
                    getText(".job-description") ||
                    "No description";

                const posted =
                    getText('[data-test="job-published-date"]') ||
                    getText("small.text-light") ||
                    "unknown";

                let budget = "Not specified";
                let experienceLevel = "Not specified";
                const detailItems = document.querySelectorAll(
                    '[data-test="job-details"] li, [data-test="job-details"] div, .job-details li'
                );
                detailItems.forEach((item) => {
                    const text = item.textContent.trim();
                    if (text.includes("Hourly") || text.includes("Fixed-price")) {
                        budget = text;
                    }
                    if (
                        text.includes("Entry") ||
                        text.includes("Intermediate") ||
                        text.includes("Expert")
                    ) {
                        experienceLevel = text;
                    }
                });

                const skills = Array.from(
                    document.querySelectorAll(
                        '[data-test="token"] span, .air3-token span'
                    )
                ).map((el) => el.textContent.trim());

                const paymentVerified = getText(
                    '[data-test="payment-verification-badge"]'
                )?.includes("Payment verified")
                    ? "Verified"
                    : "Unverified";

                const rating = getText(".air3-rating-value-text")
                    ? `${getText(".air3-rating-value-text")} stars`
                    : "No rating";

                const totalSpent = getText('[data-test="total-spent"] strong')
                    ? `${getText('[data-test="total-spent"] strong')} spent`
                    : "No spend";

                const location = getText('[data-test="location"]') || "No location";
                const clientInfo = `${paymentVerified} | ${rating} | ${totalSpent} | ${location}`;

                return {
                    job_id,
                    title,
                    description,
                    budget,
                    experienceLevel,
                    posted,
                    skills,
                    clientInfo,
                    url,
                };
            });

            return {
                ...detail,
                scrapedAt: new Date().toISOString(),
            };
        } catch (error) {
            console.error("Detail scraping error:", error.message);
            return {
                error: "Failed to scrape job details",
                details: error.message,
            };
        }
    }

    async safeScreenshot(filename) {
        const viewport = this.page.viewport && this.page.viewport();
        if (!viewport || viewport.width < 1 || viewport.height < 1) {
            await this.page.setViewport({width: 1280, height: 720});
        }
        await this.page.screenshot({path: filename, fullPage: true});
    }

    async close() {
        try {
            if (this.browser) {
                await this.browser.close();
                console.log("Browser closed");
            }
        } catch (error) {
            console.log("Error closing browser", error.message);
        }
    }
}

module.exports = WorkingUpworkScraper_NoCookie;
