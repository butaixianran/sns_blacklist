# SNS Blacklist
Block users you don't want to see on YouTube and X.

#### Language
[中文](README.cn.md)

#### Download
[Chrome Store](https://chromewebstore.google.com/detail/sns-blacklist/apojhmogahafdbbblojojmfnpljfhgoe)



# Features
* **Blacklist**: Add users to a blacklist on YouTube and X.
* **Remote Blacklist**: Load public blacklists from GitHub, similar to how ad-blocking Chrome extensions work.
* **Import/Export**: All data can be imported or exported as JSON files; sharing these on GitHub allows them to become public blacklists.
* **Multi-language**: Supports both Chinese and English.

# Screenshots
![](img/block_button_ytb.jpg)

![](img/blocked_ytb.jpg)

#### X
![](img/block_button_x.jpg)

![](img/blocked_x.jpg)

# Instructions
## Adding Users to the Blacklist
* A block button will appear next to usernames on X and YouTube posts; clicking it adds the user to the blacklist.
* To maintain your current browsing experience, blacklisted users will not be hidden immediately, but will be hidden after you refresh the page or encounter them next time.
* The user's posts and homepage on YouTube and X will be hidden.
* However, the user's specific post pages and video playback pages will not be hidden, as these are pages you have actively chosen to click on.
* A "Show" button is provided for blocked user posts, allowing you to temporarily display the post once without unblocking.
* An unblock button will appear next to the username of blocked users; clicking it will remove them from the blacklist.

## Supported Pages
This extension does not cover every page where a username appears; it focuses on key pages used in daily browsing.
* **YouTube**: Comment sections under videos and other users' homepages.
* **X**: Post feeds (waterfall flow), replies under posts, and other users' homepages.

## Adding Users to the Whitelist
* When a user is blocked by a remotely loaded blacklist on YouTube or X, they cannot be removed locally.
* However, a whitelist button will appear next to the username; clicking it adds the user to your custom whitelist to force an unblock.

## Options
### Manage Blacklist/Whitelist
In the options, you can view all blacklisted users you have added and remove them from the list.

![](img/option.jpg)

### Remote Blacklist
* You can load public blacklists from open-source GitHub projects so you don't have to organize a blacklist from scratch, similar to ad-blocking Chrome extensions.
* Sharing the blacklist JSON file exported from this extension to a public GitHub repository makes it a public blacklist.
* Add the URL of the JSON file to the remote blacklist list in this extension to load the blacklist from the remote source every time the browser starts.

### Import/Export
All blacklists, whitelists, and settings can be imported and exported.

![](img/import_export.jpg)

# ChangeLog