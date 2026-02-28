# Libarr

[Libarr](https://libarr.org) is a free, open-source, self-hostable ebook/audiobook management solution. It aims to replicate or improve upon the features of existing comercial options, such as syncing progress and annotations between devices, as well as syncing word level progress between audiobook and eBook versions of the same title. Libarr aims to addresses the need for a cohesive, feature-complete management solution that is not limited to books purchased from a specific source and without any paid subscription or additional purchases. Its flagship feature is presenting audio and text copies of a title as one synchronized book, to be listened to or read interchangebly. In addition to creating a mapping between mediums, Libarr helps in automatically organizing your titles using online metadata sources as well as extant local metadata. The management features as well as a the main book player are accesible via a web interface that is installable on mobile devices as a PWA.

TThis README goes over the deployment process, and should get you up and running.

## Preparing to Use Libarr

### Python
The first thing you need is to have Python installed, as well as any of the dependencies in deploy.py. You may need to `pip install dotenv`.

### Docker
#### Download Docker
Libarr works via several Docker Containers, if you do not have Docker installed you will need to head here: [Docker download page](https://docs.docker.com/get-started/get-docker/), and choose the download that's right for your system.

#### Creating Docker Containers
There is a simple deployment script `deploy.py`, if you run `python3 deploy.py`,  the script will guide you through creating a database password, an administrator username & password, as well as configuring a few settings. This will create an `.env` file, which will hold the settings used to configure your Libarr instance. This process may take a few minutes, but when finished you should see three running containers.

You may also create your own docker-compse file, or configure things differently manually rather than the deployment script, but that is outside the scope of this quick guide. 

### Extrenal Network Access
This can be handled in a variety of ways, or you may opt to simply use a VPN to access your networks local instance. For access outside your LAN the following steps are the recommended route to access your Libarr instance.

#### Domain Name
Aquire a domain name from a registrar like: [Cloudflare](https://www.cloudflare.com/products/registrar/), or [NameCheap](https://www.namecheap.com/). 

#### Clouflare
Set up a free [Cloudflare account](https://dash.cloudflare.com/login). Then add the domain for your Libarr instance, steps to do so [here](https://dash.cloudflare.com/login). You will also need to also [update your nameservers](https://developers.cloudflare.com/fundamentals/setup/manage-domains/add-site/#2-update-nameservers), which can be done through the registrar you bought the domain from.

Cloudflare Zero Trust is a free and easy way to get access to your Self-Hosted apps. The free tier has some included security features, management tools, and options to ensure only authorized users have access. Create a Self Hosted [Access Application](https://developers.cloudflare.com/cloudflare-one/applications/configure-apps/self-hosted-public-app/), create and connect your [Libarr instance to a tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/get-started/create-remote-tunnel/), and you should be able to access Libarr over the internet. The links above may help with configuration.

**NOTE: Libarr by default on port 7070, so you should set the URL for your tunnel to "localhost:7070"**. We also recommend reviewing your access policies to keep access limited to those authorized by you.

After this, your Libarr instance should be ready! You should be able to navigate to your domain, login via Cloudflare or your authentication provider, and access your Libarr instance!

