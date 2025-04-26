# Wisparr

Wisparr is a free, open-source, self-hostable ebook/audiobook management solution. It aims to replicate all features of existing paid options, like the syncing of progress and annotations between devices, as well as between audio and text versions of the same title. Wisparr plans to addresses the need for a cohesive, feature-complete management solution without being limited to books purchased from a specific source and without any paid subscription. Its core feature is presenting audio and text copies of a title as one synchronized book, to be listened to or read interchangebly. In addition to creating a mapping between mediums, Wisparr automatically organizes your titles using online metadata sources as well as local metadata. These management features as well as a player for titles is accesible via a web interface that is installable as a PWA.

TThis README goes over the deployment process, and should get you up and running.

## Preparing to Use Wisparr

### Python
The first thing you need is to have Python installed, as well as any of the dependencies in deploy.py. You may need to `pip install dotenv`.

### Docker
#### Download Docker
Wisparr works via several Docker Containers, if you do not have Docker installed you will need to head here: [Docker download page](https://docs.docker.com/get-started/get-docker/), and choose the download that's right for your system.

#### Creating Docker Containers
There is a simple deployment script `deploy.py`, if you run `python3 deploy.py`,  the script will guide you through creating a database password, an administrator username & password, as well as configuring a few settings. This will create an `.env` file, which will hold the settings used to configure your Wisparr instance. This process may take a few minutes, but when finished you should see three running containers.

You may also create your own docker-compse file, or configure things differently manually rather than the deployment script, but that is outside the scope of this quick guide. 

### Extrenal Network Access
This can be handled in a variety of ways, or you may opt to simply use a VPN to access your networks local instance. For access outside your LAN the following steps are the recommended route to access your Wisparr instance.

#### Domain Name
Aquire a domain name from a registrar like: [Cloudflare](https://www.cloudflare.com/products/registrar/), or [NameCheap](https://www.namecheap.com/). 

#### Clouflare
Set up a free [Cloudflare account](https://dash.cloudflare.com/login). Then add the domain for your Wisparr instance, steps to do so [here](https://dash.cloudflare.com/login). You will also need to also [update your nameservers](https://developers.cloudflare.com/fundamentals/setup/manage-domains/add-site/#2-update-nameservers), which can be done through the registrar you bought the domain from.

Cloudflare Zero Trust is a free and easy way to get access to your Self-Hosted apps. The free tier has some included security features, management tools, and options to ensure only authorized users have access. Create a Self Hosted [Access Application](https://developers.cloudflare.com/cloudflare-one/applications/configure-apps/self-hosted-public-app/), create and connect your [Wisparr instance to a tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/get-started/create-remote-tunnel/), and you should be able to access Wisparr over the internet. The links above may help with configuration.

**NOTE: Wisparr by default on port 1337, so you should set the URL for your tunnel to "localhost:1337"**. We also recommend reviewing your access policies to keep access limited to those authorized by you.

After this, your Wisparr instance should be ready! You should be able to navigate to your domain, login via Cloudflare or your authentication provider, and access your Wisparr instance!

