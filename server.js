// server.js

const fs  = require ("fs");

const express = require ("express");
const WorkingUpworkScraper_NoCookie = require("./scraper");

const app = express();

//Use express's json parser and increase the payload limit to accomodate large cookie objects

app.use (express.json({limit: "5mb"}));

const PORT = process.env.Port || 3000;

// API Health check endpoint

app.get("/", (req, res) => {
    res.status(200).json({message: "Upwork Scraper API is running."});

});

//Define the main / scrape endpoint
app.post ("/scrape", async (req, res) => {
    const {url, cookies} = req.body;

    //Validate that a URL was provided
    if (!url) {
        return res.status(400).json({error: "Upwork search URL is required."});
    }

    const normalizeUrl = (rawUrl) => {
        if (!rawUrl || typeof rawUrl !== "string") return rawUrl;
        const trimmed = rawUrl.trim();
        if (/^https?:\/\//i.test(trimmed)) return trimmed;
        return `https://${trimmed}`;
    };

    const normalizedUrl = normalizeUrl(url);
    console.log(`Received scrape request for URL: ${normalizedUrl}`);

    //choose scraper based on whether cookies are provided
    const scraper = new WorkingUpworkScraper_NoCookie();

    try{
        // Step 1: Intialize the browser, passing cookies if they exist
        const initSuccess = await scraper.init(cookies);
        if(!initSuccess){
            throw new Error("Failed to initalize the scraping browser");

        }
        // Step 2: Navigate to the user-provided URL
        const navSuccess = await scraper.navigateToUpwork(normalizedUrl);
        if(!navSuccess){
            throw new Error(`Failed to navigate to the specified URL: ${normalizedUrl}`);
        }

        const isJobDetail = /\/jobs\/~?/i.test(normalizedUrl);

        // Step 3: Scrape either list or detail page
        let result;
        if (isJobDetail) {
            result = await scraper.scrapeJobDetails();
        } else {
            result = await scraper.scrapeJobs(10);
        }

        // Step 4: Send the results back to the client
        if (Array.isArray(result)) {
            console.log(`Scraping successful. Founnd ${result.length} jobs.`);
        } else {
            console.log("Scraping successful. Found job details.");
        }
        res.status(200).json(result);

    } catch(error){
        console.error("Scraping Failed: ", error.message);
        res.status(500).json({
            error: " An internal server error occured during the scraping process.",
            details: error.message,
        });
    } finally{
        await scraper.close();
    }
  });
    app.listen(PORT, () => {
        console.log(`Upwork Scraper API listening on http://localhost:${PORT}`);
  
});
