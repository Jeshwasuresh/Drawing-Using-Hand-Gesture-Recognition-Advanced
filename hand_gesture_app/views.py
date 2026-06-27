from django.shortcuts import render
from django.http import StreamingHttpResponse, JsonResponse


def index(request):
    return render(request, 'web/index.html')
